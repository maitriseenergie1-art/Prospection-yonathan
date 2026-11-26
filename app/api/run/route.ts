import { errorResponse, json, requireOwner } from "@/lib/server";
import { sendOne, syncInbox } from "@/lib/gmail";
export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { action, campaignId } = await request.json() as { action?: string; campaignId?: string };
    if (action === "sync") return json(await syncInbox(owner));
    if (action === "send") return json(await sendOne(owner, campaignId));
    return json({ error: "Action invalide" }, 400);
  } catch (e) { return errorResponse(e); }
}
