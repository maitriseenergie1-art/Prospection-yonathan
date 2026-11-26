import { cookies } from "next/headers";
import { HttpError, requestOrigin, requireOwner } from "@/lib/server";

export async function GET(request: Request) {
  try {
    await requireOwner();
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, "Configurez GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET avant de connecter Gmail.");
    const state = crypto.randomUUID();
    (await cookies()).set("google_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
    const redirectUri = `${requestOrigin(request)}/api/google/callback`;
    const params = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: "code", access_type: "offline", prompt: "consent", scope: "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.modify", state });
    return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
  } catch (e) { return new Response(e instanceof Error ? e.message : "Erreur", { status: e instanceof HttpError ? e.status : 500 }); }
}
