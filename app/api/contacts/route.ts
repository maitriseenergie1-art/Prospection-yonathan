import { db, errorResponse, HttpError, json, now, requireOwner, uid } from "@/lib/server";

export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const body = await request.json() as { contacts?: Array<{ email?: string; firstName?: string; lastName?: string; company?: string }> };
    if (!Array.isArray(body.contacts) || body.contacts.length > 2000) throw new HttpError(400, "Import limité à 2 000 contacts par fichier");
    const d = db(); let added = 0, skipped = 0;
    for (const c of body.contacts) {
      const email = String(c.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { skipped++; continue; }
      const result = await d.prepare("INSERT OR IGNORE INTO contacts (id,owner_id,email,first_name,last_name,company,status,created_at) VALUES (?,?,?,?,?,?,?,?)")
        .bind(uid(), owner, email, String(c.firstName || "").slice(0, 120), String(c.lastName || "").slice(0, 120), String(c.company || "").slice(0, 160), "new", now()).run();
      if (result.meta.changes) added++; else skipped++;
    }
    return json({ added, skipped });
  } catch (e) { return errorResponse(e); }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { id, status } = await request.json() as { id?: string; status?: string };
    if (!id || !["new", "positive", "negative", "opted_out"].includes(status || "")) throw new HttpError(400, "Statut invalide");
    await db().prepare("UPDATE contacts SET status=? WHERE id=? AND owner_id=?").bind(status, id, owner).run();
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
