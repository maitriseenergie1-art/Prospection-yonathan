import { db, HttpError, now, uid } from "@/lib/server";
import { b64, base64url, gmail } from "@/lib/gmail";

type Header = { name: string; value: string };
type Part = { mimeType?: string; filename?: string; headers?: Header[]; body?: { data?: string }; parts?: Part[] };
type RawMessage = { id: string; threadId?: string; snippet?: string; internalDate?: string; labelIds?: string[]; payload?: Part };

const header = (part: Part | undefined, name: string) => part?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value || "";
const address = (value: string) => (value.match(/<([^>]+)>/)?.[1] || value).trim().toLowerCase();
const isEmail = (value: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value);

// Le compte demandé doit faire partie des boîtes connectées par le propriétaire.
async function connected(owner: string, email: string) {
  const row = await db().prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, email.toLowerCase()).first<{ email: string }>();
  if (!row) throw new HttpError(400, "Compte Gmail non connecté");
  return row.email;
}
function summary(m: RawMessage) {
  return {
    id: m.id, from: header(m.payload, "From"), to: header(m.payload, "To"), subject: header(m.payload, "Subject"),
    snippet: m.snippet || "", date: new Date(Number(m.internalDate || Date.now())).toISOString(), unread: !!m.labelIds?.includes("UNREAD"),
  };
}
function decode(part: Part) {
  const bytes = Uint8Array.from(atob(part.body!.data!.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const charset = header(part, "Content-Type").match(/charset="?([^";]+)/i)?.[1];
  try { return new TextDecoder(charset || "utf-8").decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
function find(part: Part, mimeType: string): Part | undefined {
  if (part.mimeType === mimeType && !part.filename && part.body?.data) return part;
  for (const child of part.parts || []) { const found = find(child, mimeType); if (found) return found; }
}
function attachments(part: Part): string[] {
  return [...(part.filename ? [part.filename] : []), ...(part.parts || []).flatMap(attachments)];
}
// Le HTML reçu n'est jamais affiché tel quel : il est converti en texte.
function htmlToText(html: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "").replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] !== "#") return entities[code.toLowerCase()] ?? whole;
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }).replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

export async function listMail(owner: string, account: string, box: "INBOX" | "SENT", q: string, pageToken: string) {
  const email = await connected(owner, account);
  const params = new URLSearchParams({ labelIds: box, maxResults: "20" });
  if (q) params.set("q", q);
  if (pageToken) params.set("pageToken", pageToken);
  const list = await gmail(owner, `messages?${params}`, {}, email);
  const messages = await Promise.all((list.messages as Array<{ id: string }> || []).map(async item => summary(
    await gmail(owner, `messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject`, {}, email) as unknown as RawMessage)));
  return { messages, nextPageToken: String(list.nextPageToken || "") };
}

export async function readMail(owner: string, account: string, id: string) {
  const email = await connected(owner, account);
  const m = await gmail(owner, `messages/${encodeURIComponent(id)}?format=full`, {}, email) as unknown as RawMessage;
  const payload = m.payload || {};
  const plain = find(payload, "text/plain"), html = find(payload, "text/html");
  const body = plain ? decode(plain) : html ? htmlToText(decode(html)) : m.snippet || "";
  const sentByMe = !!m.labelIds?.includes("SENT");
  const replyTo = address(sentByMe ? header(payload, "To").split(",")[0] : header(payload, "Reply-To") || header(payload, "From"));
  return { ...summary(m), body, replyTo, attachments: attachments(payload) };
}

export async function sendMail(owner: string, input: { account?: string; to?: string; subject?: string; body?: string; replyToId?: string }) {
  const email = await connected(owner, String(input.account || ""));
  const recipients = String(input.to || "").split(/[,;]/).map(address).filter(Boolean);
  const subject = String(input.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  const body = String(input.body || "").trim();
  if (!recipients.length || recipients.length > 20 || !recipients.every(isEmail)) throw new HttpError(400, "Destinataire invalide (20 adresses maximum, séparées par des virgules)");
  if (!subject || !body || body.length > 10000) throw new HttpError(400, "Objet et message requis (10 000 caractères maximum)");
  const d = db(), contacts: string[] = [];
  for (const to of recipients) {
    const contact = await d.prepare("SELECT id,status FROM contacts WHERE owner_id=? AND email=?").bind(owner, to).first<{ id: string; status: string }>();
    if (contact?.status === "opted_out") throw new HttpError(400, `${to} est exclu des envois`);
    if (contact) contacts.push(contact.id);
  }
  let threadId: string | undefined, threading = "";
  if (input.replyToId) {
    const prior = await gmail(owner, `messages/${encodeURIComponent(input.replyToId)}?format=metadata`, {}, email) as unknown as RawMessage;
    const messageId = header(prior.payload, "Message-ID");
    threadId = prior.threadId;
    if (messageId) threading = `In-Reply-To: ${messageId}\r\nReferences: ${`${header(prior.payload, "References")} ${messageId}`.trim()}\r\n`;
  }
  const utf8 = (value: string) => b64(new TextEncoder().encode(value));
  const raw = `From: ${email}\r\nTo: ${recipients.join(", ")}\r\nSubject: =?UTF-8?B?${utf8(subject)}?=\r\n${threading}MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${utf8(body)}`;
  const result = await gmail(owner, "messages/send", { method: "POST", body: JSON.stringify({ raw: base64url(raw), ...(threadId ? { threadId } : {}) }) }, email);
  // Garde les conversations et statistiques à jour pour les contacts importés.
  // La contrainte d'unicité porte sur le message Gmail : une seule ligne par envoi.
  if (contacts.length) await d.prepare("INSERT OR IGNORE INTO messages (id,owner_id,contact_id,campaign_id,gmail_id,thread_id,direction,subject,body,status,sent_at,gmail_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(uid(), owner, contacts[0], null, String(result.id), String(result.threadId || ""), "outbound", subject, body, "sent", now(), email).run();
  return { sent: true };
}
