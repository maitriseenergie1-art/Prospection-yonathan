import { db, HttpError, now, uid } from "@/lib/server";
import { nextDelayMinutes } from "@/lib/delay";

const accessTokens = new Map<string, { value: string; expiresAt: number }>();

function keyMaterial() {
  if (!process.env.APP_SECRET) throw new Error("APP_SECRET non configuré");
  return new TextEncoder().encode(process.env.APP_SECRET);
}
async function aesKey() {
  const digest = await crypto.subtle.digest("SHA-256", keyMaterial());
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export function b64(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)); }
function unb64(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
export async function encrypt(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(value)));
  return `${b64(iv)}.${b64(data)}`;
}
async function decrypt(value: string) {
  const [i, d] = value.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(i) }, await aesKey(), unb64(d)));
}
export async function token(owner: string, email?: string) {
  const cacheKey = `${owner}:${email?.toLowerCase() || ""}`;
  const cached = accessTokens.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
  const row = email
    ? await db().prepare("SELECT refresh_token FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, email).first<{ refresh_token: string }>()
    : await db().prepare("SELECT refresh_token FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ refresh_token: string }>();
  if (!row) throw new HttpError(400, "Gmail non connecté");
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) throw new Error("OAuth Google non configuré");
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: await decrypt(row.refresh_token), grant_type: "refresh_token" }) });
  const data = await response.json() as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !data.access_token) throw new HttpError(401, `Connexion Gmail expirée : ${data.error || response.status}`);
  accessTokens.set(cacheKey, { value: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 });
  return data.access_token;
}
export function clearCachedToken(owner: string) { for (const key of accessTokens.keys()) if (key.startsWith(`${owner}:`)) accessTokens.delete(key); }
export async function gmail(owner: string, path: string, options: RequestInit = {}, email?: string) {
  const access = await token(owner, email);
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { ...options, headers: { Authorization: `Bearer ${access}`, ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) } });
  const data = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new HttpError(response.status, String((data.error as { message?: string })?.message || "Erreur Gmail"));
  return data;
}
export function base64url(input: string) {
  const bytes = new TextEncoder().encode(input); let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function personalized(input: string, contact: { first_name: string; last_name: string; company: string }) {
  return input.replace(/\{\{\s*prenom\s*\}\}/gi, contact.first_name || "")
    .replace(/\{\{\s*nom\s*\}\}/gi, contact.last_name || "")
    .replace(/\{\{\s*entreprise\s*\}\}/gi, contact.company || "");
}
export async function sendOne(owner: string, campaignId?: string) {
  const d = db(), current = now();
  const campaign = await d.prepare(`SELECT * FROM campaigns WHERE owner_id=? AND status='active' AND next_send_at<=? ${campaignId ? "AND id=?" : ""} ORDER BY next_send_at LIMIT 1`).bind(...(campaignId ? [owner, current, campaignId] : [owner, current])).first<any>();
  if (!campaign) return { sent: false, reason: "Aucun envoi dû" };
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: campaign.timezone, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour < campaign.start_hour || hour >= campaign.end_hour) return { sent: false, reason: "Hors plage horaire" };
  const localDate = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: campaign.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const date = localDate(new Date());
  const sentRows = await d.prepare("SELECT sent_at FROM campaign_recipients WHERE campaign_id=? AND status='sent' AND sent_at>=? ORDER BY sent_at DESC LIMIT 500").bind(campaign.id, new Date(Date.now()-48*60*60*1000).toISOString()).all<{ sent_at: string }>();
  if (sentRows.results.filter(r => localDate(new Date(r.sent_at)) === date).length >= campaign.daily_cap) return { sent: false, reason: "Plafond quotidien atteint" };
  const recipient = await d.prepare("SELECT r.id AS recipient_id, c.* FROM campaign_recipients r JOIN contacts c ON c.id=r.contact_id WHERE r.campaign_id=? AND r.status='pending' AND c.status NOT IN ('opted_out','negative') ORDER BY r.rowid LIMIT 1").bind(campaign.id).first<any>();
  if (!recipient) { await d.prepare("UPDATE campaigns SET status='completed' WHERE id=?").bind(campaign.id).run(); return { sent: false, reason: "Campagne terminée" }; }
  const account = campaign.gmail_email
    ? await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, campaign.gmail_email).first<{ email: string }>()
    : await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
  if (!account) throw new HttpError(400, "Gmail non connecté");
  const delay = nextDelayMinutes(campaign.min_minutes, campaign.max_minutes, campaign.jitter_percent || 0);
  const next = new Date(Date.now() + delay * 60000).toISOString();
  const claim = await d.prepare("UPDATE campaigns SET next_send_at=? WHERE id=? AND next_send_at=? AND status='active'").bind(next, campaign.id, campaign.next_send_at).run();
  if (!claim.meta.changes) return { sent: false, reason: "Déjà pris en charge" };
  await d.prepare("UPDATE campaign_recipients SET status='sending' WHERE id=? AND status='pending'").bind(recipient.recipient_id).run();
  // Test A/B : la variante la moins envoyée, au hasard en cas d'égalité, pour des parts égales.
  const variants = campaign.variants ? JSON.parse(campaign.variants) as Array<{ subject: string; body: string }> : [];
  let template: { subject: string; body: string } = campaign;
  if (variants.length) {
    const used = await d.prepare("SELECT variant, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id=? AND variant IS NOT NULL GROUP BY variant").bind(campaign.id).all<{ variant: number; n: string }>();
    const counts = variants.map((_, i) => Number(used.results.find(u => u.variant === i)?.n || 0)), lowest = Math.min(...counts);
    const candidates = counts.flatMap((n, i) => n === lowest ? [i] : []);
    const variant = candidates[Math.floor(Math.random() * candidates.length)];
    template = variants[variant];
    await d.prepare("UPDATE campaign_recipients SET variant=? WHERE id=?").bind(variant, recipient.recipient_id).run();
  }
  const subject = personalized(template.subject, recipient), body = personalized(template.body, recipient);
  const raw = `From: ${account.email}\r\nTo: ${recipient.email}\r\nSubject: =?UTF-8?B?${b64(new TextEncoder().encode(subject))}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(new TextEncoder().encode(body))}`;
  try {
    const result = await gmail(owner, "messages/send", { method: "POST", body: JSON.stringify({ raw: base64url(raw) }) }, account.email);
    await d.prepare("UPDATE campaign_recipients SET status='sent',sent_at=? WHERE id=?").bind(current, recipient.recipient_id).run();
    await d.prepare("INSERT INTO messages (id,owner_id,contact_id,campaign_id,gmail_id,thread_id,direction,subject,body,status,sent_at,gmail_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(uid(), owner, recipient.id, campaign.id, String(result.id), String(result.threadId || ""), "outbound", subject, body, "sent", current, account.email).run();
    return { sent: true, to: recipient.email, campaign: campaign.name };
  } catch (error) {
    await d.prepare("UPDATE campaign_recipients SET status='failed',error=? WHERE id=?").bind(error instanceof Error ? error.message.slice(0, 500) : "Erreur", recipient.recipient_id).run();
    await d.prepare("UPDATE campaigns SET status='paused' WHERE id=?").bind(campaign.id).run();
    throw error;
  }
}

export async function syncInbox(owner: string) {
  const d = db();
  const accounts = await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=?").bind(owner).all<{ email: string }>();
  if (!accounts.results.length) return { imported: 0, reason: "Gmail non connecté" };
  let imported = 0;
  for (const account of accounts.results) {
    const list = await gmail(owner, "messages?labelIds=INBOX&maxResults=50&q=newer_than%3A90d", {}, account.email);
    for (const item of (list.messages as Array<{ id: string }> || [])) {
      const existing = await d.prepare("SELECT id FROM messages WHERE owner_id=? AND gmail_email=? AND gmail_id=?").bind(owner, account.email, item.id).first();
      if (existing) continue;
      const m = await gmail(owner, `messages/${encodeURIComponent(item.id)}?format=full`, {}, account.email);
      const payload = m.payload as { headers?: Array<{ name: string; value: string }>; body?: { data?: string }; parts?: Array<{ mimeType?: string; body?: { data?: string } }> };
      const header = (name: string) => payload.headers?.find(h => h.name.toLowerCase() === name)?.value || "";
      const from = header("from").match(/<([^>]+)>/)?.[1] || header("from");
      const email = from.trim().toLowerCase();
      const contact = await d.prepare("SELECT id FROM contacts WHERE owner_id=? AND email=?").bind(owner, email).first<{ id: string }>();
      if (!contact) continue;
      const encoded = payload.body?.data || payload.parts?.find(p => p.mimeType === "text/plain")?.body?.data;
      let body = String(m.snippet || "");
      if (encoded) { try { body = new TextDecoder().decode(Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))); } catch {} }
      const result = await d.prepare("INSERT OR IGNORE INTO messages (id,owner_id,contact_id,campaign_id,gmail_id,thread_id,direction,subject,body,status,sent_at,gmail_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uid(), owner, contact.id, null, item.id, String(m.threadId || ""), "inbound", header("subject"), body.slice(0, 10000), "received", new Date(Number(m.internalDate || Date.now())).toISOString(), account.email).run();
      if (result.meta.changes) imported++;
    }
    await d.prepare("UPDATE gmail_accounts SET last_sync_at=? WHERE owner_id=? AND email=?").bind(now(), owner, account.email).run();
  }
  return { imported };
}
