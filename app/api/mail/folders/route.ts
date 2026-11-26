import { db, errorResponse, HttpError, json, now, requireOwner, uid } from "@/lib/server";

export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { name } = await request.json() as { name?: string };
    const clean = String(name || "").trim().slice(0, 40);
    if (!clean) throw new HttpError(400, "Nom du dossier requis");
    const result = await db().prepare("INSERT OR IGNORE INTO mail_folders (id,owner_id,name,created_at) VALUES (?,?,?,?)").bind(uid(), owner, clean, now()).run();
    if (!result.meta.changes) throw new HttpError(409, "Ce dossier existe déjà");
    return json({ ok: true }, 201);
  } catch (e) { return errorResponse(e); }
}

// Les mails du dossier ne sont pas supprimés : ils sont seulement déclassés.
export async function DELETE(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { id } = await request.json() as { id?: string };
    await db().prepare("DELETE FROM mail_folders WHERE id=? AND owner_id=?").bind(String(id || ""), owner).run();
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
