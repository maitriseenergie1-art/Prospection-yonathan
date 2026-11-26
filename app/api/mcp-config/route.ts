import { errorResponse, HttpError, json, requestOrigin, requireOwner } from "@/lib/server";

// Réservé à une session ayant passé la double authentification : la réponse contient le jeton MCP.
export async function GET(request: Request) {
  try {
    await requireOwner();
    if (!process.env.MCP_TOKEN) throw new HttpError(503, "MCP_TOKEN non configuré");
    return json({ url: `${requestOrigin(request)}/mcp`, token: process.env.MCP_TOKEN });
  } catch (e) { return errorResponse(e); }
}
