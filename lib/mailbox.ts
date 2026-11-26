import { db, HttpError, now, uid } from "@/lib/server";
import { b64, base64url, gmail } from "@/lib/gmail";

type Header = { name: string; value: string };
type Part = { mimeType?: string; filename?: string; headers?: Header[]; body?: { data?: string; attachmentId?: string; size?: number }; parts?: Part[] };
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
    snippet: decodeEntities(m.snippet || ""), date: new Date(Number(m.internalDate || Date.now())).toISOString(), unread: !!m.labelIds?.includes("UNREAD"),
  };
}
function decode(part: Part) {
  const bytes = Uint8Array.from(atob(part.body!.data!.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const charset = header(part, "Content-Type").match(/charset="?([^";]+)/i)?.[1];
  try { return new TextDecoder(charset || "utf-8").decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
function find(part: Part, mimeType: string): Part | undefined {
  if (part.mimeType === mimeType && !part.filename && (part.body?.data || part.body?.attachmentId)) return part;
  for (const child of part.parts || []) { const found = find(child, mimeType); if (found) return found; }
}
const flatten = (part: Part): Part[] => [part, ...(part.parts || []).flatMap(flatten)];
function decodeEntities(text: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return entities[code.toLowerCase()] ?? whole;
    const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
}
// Les gros contenus et les images intégrées sont livrés à part par Gmail.
async function loaded(owner: string, account: string, messageId: string, part: Part): Promise<Part> {
  if (part.body?.data || !part.body?.attachmentId) return part;
  const file = await gmail(owner, `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(part.body.attachmentId)}`, {}, account);
  return { ...part, body: { ...part.body, data: String(file.data || "") } };
}
// Remplace les références « cid: » par les images intégrées, dans la limite de 3 Mo.
async function withInlineImages(owner: string, account: string, messageId: string, html: string, parts: Part[]) {
  let budget = 3_000_000;
  for (const part of parts) {
    const cid = header(part, "Content-ID").replace(/[<>]/g, "");
    const size = part.body?.size || 0;
    if (!cid || !/^image\/(png|jpe?g|gif|webp)$/i.test(part.mimeType || "") || !html.includes(`cid:${cid}`) || size > budget) continue;
    budget -= size;
    const data = (await loaded(owner, account, messageId, part)).body?.data;
    if (data) html = html.split(`cid:${cid}`).join(`data:${part.mimeType};base64,${data.replace(/-/g, "+").replace(/_/g, "/")}`);
  }
  return html;
}

const metadata = async (owner: string, email: string, id: string) => await gmail(owner, `messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject`, {}, email) as unknown as RawMessage;
const marks = (values: unknown[]) => values.map(() => "?").join(",");
const ids = (list: Record<string, unknown>) => (list.messages as Array<{ id: string }> || []).map(m => m.id);
const COLUMNS = `gmail_id AS id, from_addr AS "from", to_addr AS "to", subject, snippet, date, (unread AND NOT read_here) AS unread, folder_id AS "folderId"`;

// Enregistre les mails encore inconnus ; ceux déjà en base ne sont pas redemandés à Gmail.
async function store(owner: string, email: string, wanted: string[]) {
  if (!wanted.length) return;
  const d = db();
  const known = await d.prepare(`SELECT gmail_id FROM mail_cache WHERE owner_id=? AND gmail_email=? AND gmail_id IN (${marks(wanted)})`).bind(owner, email, ...wanted).all<{ gmail_id: string }>();
  const have = new Set(known.results.map(r => r.gmail_id));
  const fresh = await Promise.all(wanted.filter(id => !have.has(id)).map(id => metadata(owner, email, id)));
  for (const raw of fresh) {
    const m = summary(raw);
    await d.prepare("INSERT OR IGNORE INTO mail_cache (owner_id,gmail_email,gmail_id,from_addr,to_addr,subject,snippet,date,unread,in_inbox,in_sent) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(owner, email, m.id, m.from, m.to, m.subject, m.snippet, m.date, m.unread, !!raw.labelIds?.includes("INBOX"), !!raw.labelIds?.includes("SENT")).run();
  }
}

// Lecture immédiate depuis la base, sans appel à Gmail.
export async function listMail(owner: string, account: string, box: "inbox" | "sent" | "folder", folderId: string, limit: number) {
  const email = await connected(owner, account), d = db();
  const filter = box === "folder" ? "folder_id=?" : box === "sent" ? "in_sent AND folder_id IS NULL" : "in_inbox AND folder_id IS NULL";
  const take = Math.max(1, Math.min(500, Math.floor(limit) || 25));
  const rows = await d.prepare(`SELECT ${COLUMNS} FROM mail_cache WHERE owner_id=? AND gmail_email=? AND ${filter} ORDER BY date DESC LIMIT ${take + 1}`)
    .bind(owner, email, ...(box === "folder" ? [folderId] : [])).all();
  const folders = await d.prepare("SELECT f.id, f.name, COUNT(m.gmail_id)::int AS count FROM mail_folders f LEFT JOIN mail_cache m ON m.folder_id=f.id AND m.gmail_email=? WHERE f.owner_id=? GROUP BY f.id, f.name, f.created_at ORDER BY f.created_at").bind(email, owner).all();
  return { messages: rows.results.slice(0, take), hasMore: rows.results.length > take, folders: folders.results };
}

// Va chercher les nouveautés dans Gmail et met la base à jour.
export async function syncMail(owner: string, account: string, box: "inbox" | "sent", pageToken: string, q: string) {
  const email = await connected(owner, account), d = db();
  const column = box === "sent" ? "in_sent" : "in_inbox";
  const params = new URLSearchParams({ labelIds: box === "sent" ? "SENT" : "INBOX", maxResults: "25" });
  if (q) params.set("q", q);
  if (pageToken) params.set("pageToken", pageToken);
  const list = await gmail(owner, `messages?${params}`, {}, email);
  const found = ids(list), nextPageToken = String(list.nextPageToken || "");
  await store(owner, email, found);
  if (found.length) await d.prepare(`UPDATE mail_cache SET ${column}=true WHERE owner_id=? AND gmail_email=? AND gmail_id IN (${marks(found)})`).bind(owner, email, ...found).run();
  if (q) {
    const rows = found.length ? (await d.prepare(`SELECT ${COLUMNS} FROM mail_cache WHERE owner_id=? AND gmail_email=? AND gmail_id IN (${marks(found)}) ORDER BY date DESC`).bind(owner, email, ...found).all()).results : [];
    return { nextPageToken, messages: rows };
  }
  if (!pageToken) {
    // Mails supprimés ou archivés dans Gmail depuis le dernier passage.
    if (!found.length) await d.prepare(`UPDATE mail_cache SET ${column}=false WHERE owner_id=? AND gmail_email=?`).bind(owner, email).run();
    else await d.prepare(`UPDATE mail_cache SET ${column}=false WHERE owner_id=? AND gmail_email=? AND date>(SELECT MIN(date) FROM mail_cache WHERE owner_id=? AND gmail_email=? AND gmail_id IN (${marks(found)})) AND gmail_id NOT IN (${marks(found)})`)
      .bind(owner, email, owner, email, ...found, ...found).run();
    const unread = ids(await gmail(owner, "messages?labelIds=UNREAD&maxResults=100", {}, email));
    await d.prepare(`UPDATE mail_cache SET unread=${unread.length ? `gmail_id IN (${marks(unread)})` : "false"} WHERE owner_id=? AND gmail_email=?`).bind(...unread, owner, email).run();
  }
  return { nextPageToken };
}

async function fetchMessage(owner: string, email: string, id: string) {
  const m = await gmail(owner, `messages/${encodeURIComponent(id)}?format=full`, {}, email) as unknown as RawMessage;
  const payload = m.payload || {};
  const htmlPart = find(payload, "text/html"), plainPart = find(payload, "text/plain");
  // Le HTML n'est affiché que dans un cadre isolé côté navigateur (scripts bloqués).
  const html = htmlPart ? await withInlineImages(owner, email, m.id, decode(await loaded(owner, email, m.id, htmlPart)), flatten(payload)) : "";
  const body = html ? "" : plainPart ? decode(await loaded(owner, email, m.id, plainPart)) : decodeEntities(m.snippet || "");
  const sentByMe = !!m.labelIds?.includes("SENT");
  const replyTo = address(sentByMe ? header(payload, "To").split(",")[0] : header(payload, "Reply-To") || header(payload, "From"));
  return { ...summary(m), html, body, replyTo, attachments: flatten(payload).filter(p => p.filename && !(header(p, "Content-ID") && html)).map(p => ({ name: p.filename!, size: p.body?.size || 0 })) };
}

export async function readMail(owner: string, account: string, id: string) {
  const email = await connected(owner, account), d = db();
  await store(owner, email, [id]);
  const row = await d.prepare(`SELECT ${COLUMNS}, content FROM mail_cache WHERE owner_id=? AND gmail_email=? AND gmail_id=?`).bind(owner, email, id).first<Record<string, unknown> & { content: string | null }>();
  if (!row) throw new HttpError(404, "Message introuvable");
  let content = row.content;
  if (!content) {
    const { html, body, replyTo, attachments } = await fetchMessage(owner, email, id);
    content = JSON.stringify({ html, body, replyTo, attachments });
    // Les mails très lourds ne sont pas copiés, pour préserver la place en base.
    if (content.length <= 1_500_000) await d.prepare("UPDATE mail_cache SET content=? WHERE owner_id=? AND gmail_email=? AND gmail_id=?").bind(content, owner, email, id).run();
  }
  await d.prepare("UPDATE mail_cache SET read_here=true WHERE owner_id=? AND gmail_email=? AND gmail_id=?").bind(owner, email, id).run();
  return { ...row, ...JSON.parse(content), unread: false };
}

export async function fileMail(owner: string, account: string, wanted: string[], folderId: string | null) {
  const email = await connected(owner, account), d = db();
  if (folderId && !await d.prepare("SELECT id FROM mail_folders WHERE id=? AND owner_id=?").bind(folderId, owner).first()) throw new HttpError(404, "Dossier introuvable");
  const result = await d.prepare(`UPDATE mail_cache SET folder_id=? WHERE owner_id=? AND gmail_email=? AND gmail_id IN (${marks(wanted)})`).bind(folderId, owner, email, ...wanted).run();
  if (!result.meta.changes) throw new HttpError(404, "Message introuvable");
  return { moved: result.meta.changes };
}

// Mise à la corbeille Gmail (récupérable 30 jours), jamais de suppression définitive.
export async function trashMail(owner: string, account: string, wanted: string[]) {
  const email = await connected(owner, account), d = db();
  let removed = 0;
  for (const id of wanted) {
    try { await gmail(owner, `messages/${encodeURIComponent(id)}/trash`, { method: "POST" }, email); }
    catch (error) {
      if (error instanceof HttpError && /insufficient/i.test(error.message)) throw new HttpError(403, "Pour supprimer, reconnectez Gmail (Paramètres → Connecter Gmail) et acceptez la nouvelle autorisation.");
      throw error;
    }
    await d.prepare("DELETE FROM mail_cache WHERE owner_id=? AND gmail_email=? AND gmail_id=?").bind(owner, email, id).run();
    removed++;
  }
  return { removed };
}

// Historique d'un contact : campagnes, mails du CRM et échanges retrouvés dans Gmail.
export async function contactHistory(owner: string, contactId: string) {
  const d = db();
  const contact = await d.prepare("SELECT id,email,first_name,last_name,company,status FROM contacts WHERE owner_id=? AND id=?").bind(owner, contactId).first<{ id: string; email: string; first_name: string; last_name: string; company: string; status: string }>();
  if (!contact) throw new HttpError(404, "Contact introuvable");
  const target = contact.email.toLowerCase();
  const involves = (value: string) => value.split(",").some(part => address(part) === target);
  const accounts = (await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=?").bind(owner).all<{ email: string }>()).results;
  let warning = "";
  for (const { email } of accounts) {
    try {
      const params = new URLSearchParams({ q: `{from:${target} to:${target}}`, maxResults: "50" });
      await store(owner, email, ids(await gmail(owner, `messages?${params}`, {}, email)));
    } catch (error) { warning = `Gmail (${email}) n’a pas répondu : l’historique peut être incomplet.`; console.error(error); }
  }
  type Entry = { id: string; gmailId: string; account: string; direction: "inbound" | "outbound"; date: string; subject: string; text: string; full: boolean; campaign: string; variant: string };
  const campaigns = (await d.prepare("SELECT c.id,c.name,c.status AS campaign_status,c.variants,r.status,r.sent_at,r.variant,r.error FROM campaign_recipients r JOIN campaigns c ON c.id=r.campaign_id WHERE c.owner_id=? AND r.contact_id=?").bind(owner, contactId)
    .all<{ id: string; name: string; campaign_status: string; variants: string | null; status: string; sent_at: string | null; variant: number | null; error: string | null }>()).results;
  const variantName = (c?: { variants: string | null; variant: number | null }) => c?.variants && c.variant !== null ? String(JSON.parse(c.variants)[c.variant]?.label || `Variante ${c.variant + 1}`) : "";
  const entries = new Map<string, Entry>();
  const recorded = (await d.prepare("SELECT id,gmail_id,gmail_email,campaign_id,direction,subject,body,sent_at FROM messages WHERE owner_id=? AND contact_id=?").bind(owner, contactId)
    .all<{ id: string; gmail_id: string | null; gmail_email: string | null; campaign_id: string | null; direction: "inbound" | "outbound"; subject: string; body: string; sent_at: string }>()).results;
  for (const m of recorded) {
    const campaign = campaigns.find(c => c.id === m.campaign_id);
    entries.set(m.gmail_id || m.id, { id: m.gmail_id || m.id, gmailId: m.gmail_id || "", account: m.gmail_email || "", direction: m.direction, date: m.sent_at, subject: m.subject, text: m.body, full: true, campaign: campaign?.name || "", variant: variantName(campaign) });
  }
  const cached = (await d.prepare("SELECT gmail_id,gmail_email,from_addr,to_addr,subject,snippet,date FROM mail_cache WHERE owner_id=? AND (strpos(lower(from_addr), ?)>0 OR strpos(lower(to_addr), ?)>0) ORDER BY date DESC LIMIT 200").bind(owner, target, target)
    .all<{ gmail_id: string; gmail_email: string; from_addr: string; to_addr: string; subject: string; snippet: string; date: string }>()).results;
  for (const m of cached) {
    if (entries.has(m.gmail_id)) continue;
    const direction = involves(m.from_addr) ? "inbound" : involves(m.to_addr) ? "outbound" : null;
    if (direction) entries.set(m.gmail_id, { id: m.gmail_id, gmailId: m.gmail_id, account: m.gmail_email, direction, date: m.date, subject: m.subject, text: m.snippet, full: false, campaign: "", variant: "" });
  }
  return {
    contact, warning,
    entries: [...entries.values()].sort((a, b) => a.date.localeCompare(b.date)),
    // Envois pas encore partis ou en échec.
    planned: campaigns.filter(c => c.status !== "sent").map(c => ({ name: c.name, status: c.status, campaignStatus: c.campaign_status, error: c.error || "" })),
  };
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
