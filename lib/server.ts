import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

const OWNER = "yonathan";
const OWNER_EMAIL = "maitriseenergie1@gmail.com";
export function allowedEmail(email?: string | null) {
  return process.env.ALLOWED_EMAIL?.trim().toLowerCase() === OWNER_EMAIL && email?.trim().toLowerCase() === OWNER_EMAIL;
}
let pool: ReturnType<typeof postgres> | null = null;
function client() {
  let url = process.env.DATABASE_URL;
  if (!url && process.env.DATABASE_PASSWORD && process.env.SUPABASE_URL) {
    const ref = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
    url = `postgresql://postgres.${ref}:${encodeURIComponent(process.env.DATABASE_PASSWORD)}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres`;
  }
  if (!url) throw new Error("Connexion PostgreSQL non configurée");
  return pool ??= postgres(url, { max: 1, prepare: false, ssl: "require" });
}
function query(input: string) {
  let n = 0;
  let sql = input.replace(/\?/g, () => `$${++n}`).replace(/ORDER BY r\.rowid/g, "ORDER BY r.id");
  if (/^INSERT OR IGNORE INTO/i.test(sql)) sql = sql.replace(/^INSERT OR IGNORE INTO/i, "INSERT INTO") + " ON CONFLICT DO NOTHING";
  return sql;
}
class Statement {
  private args: unknown[] = [];
  constructor(private text: string) {}
  bind(...args: unknown[]) { this.args = args; return this; }
  private execute() { return client().unsafe(query(this.text), this.args as string[]); }
  async all<T = Record<string, unknown>>() { return { results: await this.execute() as unknown as T[] }; }
  async first<T = Record<string, unknown>>() { return (await this.execute())[0] as T | null ?? null; }
  async run() { const rows = await this.execute(); return { meta: { changes: rows.count ?? 0 } }; }
}
export const db = () => ({ prepare: (text: string) => new Statement(text) });
export const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();
export function requestOrigin(request: Request) {
  const internal = new URL(request.url);
  const host = request.headers.get("host") || internal.host;
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || internal.protocol.slice(0, -1);
  return new URL(`${protocol}://${host}`).origin;
}

function supabase() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) throw new Error("Supabase Auth non configuré");
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
export const authClient = supabase;
export async function authUser() {
  const jar = await cookies();
  let access = jar.get("sb_access")?.value;
  const refresh = jar.get("sb_refresh")?.value;
  // Le cookie d'accès expire au bout d'une heure : le jeton de renouvellement suffit alors.
  if (!access && !refresh) return null;
  const sb = supabase();
  const checked = access ? await sb.auth.getUser(access) : null;
  let user = checked?.error ? null : checked?.data.user ?? null;
  if (!user && refresh) {
    const renewed = await sb.auth.refreshSession({ refresh_token: refresh });
    if (renewed.data.session) {
      access = renewed.data.session.access_token;
      const secure = process.env.NODE_ENV === "production";
      jar.set("sb_access", access, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 3600 });
      jar.set("sb_refresh", renewed.data.session.refresh_token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
      user = renewed.data.user;
    }
  }
  if (!user || !allowedEmail(user.email)) return null;
  return user;
}
async function signature(value: string) {
  if (!process.env.APP_SECRET) throw new Error("APP_SECRET non configuré");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(process.env.APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
// Preuves signées : « pw » = mot de passe validé (10 min), « 2fa » = code email validé (30 jours).
type Proof = "pw" | "2fa";
export async function signedProof(purpose: Proof, seconds: number) {
  const value = `${purpose}.${Date.now() + seconds * 1000}`;
  return `${value}.${await signature(value)}`;
}
export async function proofValid(purpose: Proof, cookie?: string) {
  const [kind, expiry, mac] = cookie?.split(".") || [];
  if (kind !== purpose || !expiry || !mac || Number(expiry) < Date.now()) return false;
  return mac === await signature(`${kind}.${expiry}`);
}
export async function passwordValid(password?: string) {
  if (!process.env.ACCESS_CODE) throw new Error("ACCESS_CODE non configuré");
  return await signature(`password:${password || ""}`) === await signature(`password:${process.env.ACCESS_CODE}`);
}
export async function gateValid() {
  if (!await authUser()) return false;
  return proofValid("2fa", (await cookies()).get("jordan_2fa")?.value);
}
export async function requireOwner(request?: Request, useGate = true) {
  if (!useGate && request) {
    const token = request.headers.get("authorization")?.replace(/^Bearer /i, "");
    if (process.env.MCP_TOKEN && token === process.env.MCP_TOKEN) return OWNER;
    throw new HttpError(401, "Jeton MCP invalide");
  }
  if (!await authUser()) throw new HttpError(401, "Connexion requise");
  if (!await gateValid()) throw new HttpError(403, "Double authentification requise");
  if (request && request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== requestOrigin(request)) throw new HttpError(403, "Origine refusée");
  }
  return OWNER;
}
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Erreur serveur";
  return /password authentication failed|PostgreSQL non configurée/i.test(message)
    ? "Base de données inaccessible : le mot de passe de la base est absent ou incorrect." : message;
}
export function errorResponse(error: unknown) {
  const e = error instanceof HttpError ? error : new HttpError(500, errorMessage(error));
  return Response.json({ error: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}
export function json(data: unknown, status = 200) { return Response.json(data, { status, headers: { "Cache-Control": "no-store" } }); }
