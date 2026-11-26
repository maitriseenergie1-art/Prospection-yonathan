import { authClient, errorResponse, HttpError, json, requestOrigin } from "@/lib/server";
export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== requestOrigin(request)) throw new HttpError(403, "Origine refusée");
    const { email } = await request.json() as { email?: string };
    if (!process.env.ALLOWED_EMAIL || email?.trim().toLowerCase() !== process.env.ALLOWED_EMAIL.toLowerCase()) throw new HttpError(403, "Adresse non autorisée");
    const { error } = await authClient().auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: requestOrigin(request) } });
    if (error) throw new HttpError(400, error.message);
    return json({ sent: true });
  } catch (e) { return errorResponse(e); }
}
