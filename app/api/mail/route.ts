import { errorResponse, HttpError, json, requireOwner } from "@/lib/server";
import { listMail, readMail, sendMail } from "@/lib/mailbox";

export async function GET(request: Request) {
  try {
    const owner = await requireOwner();
    const p = new URL(request.url).searchParams;
    const account = p.get("account") || "";
    const id = p.get("id");
    if (id) return json(await readMail(owner, account, id));
    return json(await listMail(owner, account, p.get("box") === "sent" ? "SENT" : "INBOX", p.get("q") || "", p.get("pageToken") || ""));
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
