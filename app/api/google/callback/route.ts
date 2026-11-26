import { cookies } from "next/headers";
import { db, now, requestOrigin, requireOwner } from "@/lib/server";
import { clearCachedToken, encrypt } from "@/lib/gmail";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = requestOrigin(request);
  try {
    const owner = await requireOwner();
    const state = (await cookies()).get("google_oauth_state")?.value;
    if (!state || state !== url.searchParams.get("state")) throw new Error("État OAuth invalide");
    (await cookies()).delete("google_oauth_state");
    const code = url.searchParams.get("code"); if (!code) throw new Error(url.searchParams.get("error") || "Autorisation refusée");
    const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "", redirect_uri: `${origin}/api/google/callback`, grant_type: "authorization_code" }) });
    const token = await response.json() as { access_token?: string; refresh_token?: string; error?: string };
    if (!response.ok || !token.access_token) throw new Error(token.error || "Échange OAuth impossible");
    const profileResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${token.access_token}` } });
    const profile = await profileResponse.json() as { emailAddress?: string };
    if (!profileResponse.ok || !profile.emailAddress) throw new Error("Adresse Gmail introuvable");
    const accountEmail = profile.emailAddress.toLowerCase();
    const existing = await db().prepare("SELECT refresh_token FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, accountEmail).first<{ refresh_token: string }>();
    const refresh = token.refresh_token ? await encrypt(token.refresh_token) : existing?.refresh_token;
    if (!refresh) throw new Error("Google n’a pas fourni de jeton de renouvellement");
    await db().prepare("INSERT INTO gmail_accounts (owner_id,email,refresh_token,connected_at,last_sync_at) VALUES (?,?,?,?,?) ON CONFLICT(owner_id,email) DO UPDATE SET refresh_token=excluded.refresh_token,connected_at=excluded.connected_at")
      .bind(owner, accountEmail, refresh, now(), null).run();
    clearCachedToken(owner);
    return Response.redirect(`${origin}/?connected=1`, 302);
  } catch (e) { return Response.redirect(`${origin}/?google_error=${encodeURIComponent(e instanceof Error ? e.message : "Erreur Google")}`, 302); }
}
