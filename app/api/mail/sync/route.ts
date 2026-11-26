import { errorResponse, json, requireOwner } from "@/lib/server";
import { syncMail } from "@/lib/mailbox";

export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { account, box, pageToken, q } = await request.json() as { account?: string; box?: string; pageToken?: string; q?: string };
    return json(await syncMail(owner, String(account || ""), box === "sent" ? "sent" : "inbox", String(pageToken || ""), String(q || "")));
  } catch (e) { return errorResponse(e); }
}
