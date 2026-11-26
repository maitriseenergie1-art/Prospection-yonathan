import { db, errorResponse, HttpError, json, requireOwner } from "@/lib/server";
import { clearCachedToken } from "@/lib/gmail";
export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { email } = await request.json() as { email?: string };
    if (!email) throw new HttpError(400, "Compte Gmail requis");
    await db().prepare("DELETE FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, email.toLowerCase()).run();
    clearCachedToken(owner);
    // La copie des mails de cette boîte est effacée avec la connexion.
    await db().prepare("DELETE FROM mail_cache WHERE owner_id=? AND gmail_email=?").bind(owner, email.toLowerCase()).run();
    await db().prepare("UPDATE campaigns SET status='paused' WHERE owner_id=? AND gmail_email=? AND status='active'").bind(owner, email.toLowerCase()).run();
    return json({ ok: true });
  }
  catch (e) { return errorResponse(e); }
}
