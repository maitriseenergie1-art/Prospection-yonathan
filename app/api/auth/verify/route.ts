import { cookies } from "next/headers";
import { allowedEmail, authClient, errorResponse, HttpError, json, requestOrigin } from "@/lib/server";
export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== requestOrigin(request)) throw new HttpError(403, "Origine refusée");
    const { email, token } = await request.json() as { email?: string; token?: string };
    if (!allowedEmail(email)) throw new HttpError(403, "Accès refusé");
    if (!/^\d{6}$/.test(token?.trim() || "")) throw new HttpError(400, "Saisissez le code à six chiffres reçu par email");
    const { data, error } = await authClient().auth.verifyOtp({ email: email!.trim(), token: token!.trim(), type: "email" });
    if (error || !data.session) throw new HttpError(401, error?.message || "Code email invalide");
    const jar = await cookies(), secure = process.env.NODE_ENV === "production";
    jar.set("sb_access", data.session.access_token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 3600 });
    jar.set("sb_refresh", data.session.refresh_token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
    return json({ authenticated: true });
  } catch (e) { return errorResponse(e); }
}
