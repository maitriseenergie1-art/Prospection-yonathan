import { cookies } from "next/headers";
import { authClient, errorResponse, HttpError, json, requestOrigin } from "@/lib/server";
export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== requestOrigin(request)) throw new HttpError(403, "Origine refusée");
    const { accessToken, refreshToken } = await request.json() as { accessToken?: string; refreshToken?: string };
    if (!accessToken || !refreshToken) throw new HttpError(400, "Session invalide");
    const { data: { user }, error } = await authClient().auth.getUser(accessToken);
    if (error || !user || !process.env.ALLOWED_EMAIL || user.email?.toLowerCase() !== process.env.ALLOWED_EMAIL.toLowerCase()) throw new HttpError(403, "Adresse non autorisée");
    const jar = await cookies(), secure = process.env.NODE_ENV === "production";
    jar.set("sb_access", accessToken, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 3600 });
    jar.set("sb_refresh", refreshToken, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
    return json({ authenticated: true });
  } catch (e) { return errorResponse(e); }
}
