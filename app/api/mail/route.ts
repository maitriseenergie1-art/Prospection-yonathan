import { errorResponse, HttpError, json, requireOwner } from "@/lib/server";
import { fileMail, listMail, readMail, sendMail, trashMail } from "@/lib/mailbox";

export async function GET(request: Request) {
  try {
    const owner = await requireOwner();
    const p = new URL(request.url).searchParams;
    const account = p.get("account") || "";
    const id = p.get("id");
    if (id) return json(await readMail(owner, account, id));
    const box = p.get("box");
    return json(await listMail(owner, account, box === "sent" || box === "folder" ? box : "inbox", p.get("folder") || "", Number(p.get("limit"))));
  } catch (e) { return errorResponse(e); }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const body = await request.json() as { account?: string; to?: string; subject?: string; body?: string; replyToId?: string };
    if (!body) throw new HttpError(400, "Message invalide");
    return json(await sendMail(owner, body));
  } catch (e) { return errorResponse(e); }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { account, ids, folderId } = await request.json() as { account?: string; ids?: string[]; folderId?: string | null };
    if (!account || !Array.isArray(ids) || !ids.length || ids.length > 100) throw new HttpError(400, "Sélection invalide (100 mails maximum)");
    return json(await fileMail(owner, account, ids.map(String), folderId || null));
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { account, ids } = await request.json() as { account?: string; ids?: string[] };
    if (!account || !Array.isArray(ids) || !ids.length || ids.length > 100) throw new HttpError(400, "Sélection invalide (100 mails maximum)");
    return json(await trashMail(owner, account, ids.map(String)));
  } catch (e) { return errorResponse(e); }
}
