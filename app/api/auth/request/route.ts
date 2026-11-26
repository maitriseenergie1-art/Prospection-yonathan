import { cookies } from "next/headers";
import { allowedEmail, authClient, errorResponse, HttpError, json, passwordValid, requestOrigin, signedProof } from "@/lib/server";
// Étape 1 : adresse + mot de passe. Le code email n'est envoyé que si les deux sont corrects.
export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== requestOrigin(request)) throw new HttpError(403, "Origine refusée");
    const { email, password } = await request.json() as { email?: string; password?: string };
    const validPassword = await passwordValid(password);
    if (!allowedEmail(email) || !validPassword) throw new HttpError(401, "Adresse ou mot de passe incorrect");
    const { error } = await authClient().auth.signInWithOtp({ email: email!.trim(), options: { shouldCreateUser: false } });
    if (error) throw new HttpError(400, error.message);
    (await cookies()).set("jordan_pw", await signedProof("pw", 600), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
    return json({ sent: true });
  } catch (e) { return errorResponse(e); }
}
