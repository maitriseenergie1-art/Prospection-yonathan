import { errorResponse, json, requireOwner } from "@/lib/server";
import { contactHistory } from "@/lib/mailbox";

export async function GET(request: Request) {
  try {
    const owner = await requireOwner();
    return json(await contactHistory(owner, new URL(request.url).searchParams.get("id") || ""));
  } catch (e) { return errorResponse(e); }
}
