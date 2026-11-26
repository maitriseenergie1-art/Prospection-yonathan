import { db, errorResponse, json, requireOwner } from "@/lib/server";
export async function POST(request: Request) {
  try { const owner = await requireOwner(request); await db().prepare("DELETE FROM gmail_accounts WHERE owner_id=?").bind(owner).run(); await db().prepare("UPDATE campaigns SET status='paused' WHERE owner_id=? AND status='active'").bind(owner).run(); return json({ ok: true }); }
  catch (e) { return errorResponse(e); }
}
