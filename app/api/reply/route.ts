import { db, errorResponse, HttpError, json, now, requireOwner, uid } from "@/lib/server";
import { gmail } from "@/lib/gmail";

function b64url(value: string) {
  const bytes = new TextEncoder().encode(value); let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { contactId, body } = await request.json() as { contactId?: string; body?: string };
    if (!contactId || !body?.trim() || body.length > 10000) throw new HttpError(400, "Message invalide");
    const d = db();
    const contact = await d.prepare("SELECT email,status FROM contacts WHERE owner_id=? AND id=?").bind(owner, contactId).first<{ email: string; status: string }>();
    if (!contact || contact.status === "opted_out") throw new HttpError(400, "Contact indisponible");
    const last = await d.prepare("SELECT gmail_id,thread_id,subject,gmail_email FROM messages WHERE owner_id=? AND contact_id=? AND gmail_id IS NOT NULL ORDER BY sent_at DESC LIMIT 1").bind(owner, contactId).first<{ gmail_id: string; thread_id: string; subject: string; gmail_email: string | null }>();
    if (!last?.thread_id) throw new HttpError(400, "Aucune conversation Gmail à laquelle répondre");
    const prior = await gmail(owner, `messages/${encodeURIComponent(last.gmail_id)}?format=metadata`, {}, last.gmail_email || undefined);
    const headers = (prior.payload as { headers?: Array<{ name: string; value: string }> })?.headers || [];
    const get = (name: string) => headers.find(h => h.name.toLowerCase() === name)?.value || "";
    const messageId = get("Message-ID");
    const cleanSubject = last.subject.replace(/[\r\n]+/g, " ");
    const subject = cleanSubject.startsWith("Re:") ? cleanSubject : `Re: ${cleanSubject}`;
    const account = last.gmail_email
      ? await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, last.gmail_email).first<{ email: string }>()
      : await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
    if (!account) throw new HttpError(400, "Gmail non connecté");
    const safeBody = btoa(String.fromCharCode(...new TextEncoder().encode(body.trim())));
    const safeSubject = btoa(String.fromCharCode(...new TextEncoder().encode(subject)));
    const raw = `From: ${account.email}\r\nTo: ${contact.email}\r\nSubject: =?UTF-8?B?${safeSubject}?=\r\n${messageId ? `In-Reply-To: ${messageId}\r\nReferences: ${get("References") || messageId}\r\n` : ""}MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${safeBody}`;
    const result = await gmail(owner, "messages/send", { method: "POST", body: JSON.stringify({ raw: b64url(raw), threadId: last.thread_id }) }, account.email);
    await d.prepare("INSERT INTO messages (id,owner_id,contact_id,campaign_id,gmail_id,thread_id,direction,subject,body,status,sent_at,gmail_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(uid(), owner, contactId, null, String(result.id), String(result.threadId || last.thread_id), "outbound", subject, body.trim(), "sent", now(), account.email).run();
    return json({ sent: true });
  } catch (e) { return errorResponse(e); }
}
