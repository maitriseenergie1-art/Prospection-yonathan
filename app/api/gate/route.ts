import { cookies } from "next/headers";
import { authUser, errorResponse, gateCookie, gateValid, HttpError, json } from "@/lib/server";

export async function GET() { return json({ authenticated: !!await authUser(), unlocked: await gateValid() }); }
export async function POST(request: Request) {
  try {
    if (!await authUser()) throw new HttpError(401, "Connexion email requise");
    const { code } = await request.json() as { code?: string };
    if (!process.env.ACCESS_CODE || code?.trim() !== process.env.ACCESS_CODE) throw new HttpError(401, "Code incorrect");
    (await cookies()).set("jordan_gate", await gateCookie(), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 2592000 });
    return json({ unlocked: true });
  } catch (e) { return errorResponse(e); }
}
