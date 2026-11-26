// Enregistre le mot de passe de la base dans .env.local (saisie masquée) puis teste la connexion.
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import postgres from "postgres";

const file = new URL("../.env.local", import.meta.url);
let muted = false;
const output = new Writable({ write(chunk, encoding, done) { if (!muted) process.stdout.write(chunk, encoding); done(); } });
const input = createInterface({ input: process.stdin, output, terminal: true });
const answer = new Promise(resolve => input.question("Collez le mot de passe de la base (il reste invisible) puis Entrée : ", resolve));
muted = true;
const password = (await answer).trim();
input.close();
process.stdout.write("\n");

if (!password) { console.error("Rien n’a été saisi."); process.exit(1); }
if (/[\s#$'"`\\]/.test(password)) { console.error("Ce mot de passe contient un caractère mal lu dans .env.local. Dans Supabase, utilisez « Generate a password »."); process.exit(1); }

const text = await readFile(file, "utf8");
const url = text.match(/^SUPABASE_URL=(.+)$/m)?.[1].trim();
if (!url) { console.error("SUPABASE_URL absent de .env.local."); process.exit(1); }
const ref = new URL(url).hostname.split(".")[0];
const sql = postgres(`postgresql://postgres.${ref}:${encodeURIComponent(password)}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres`, { max: 1, prepare: false, ssl: "require", connect_timeout: 15 });
try {
  await sql`select gmail_email from public.messages limit 1`;
  await sql`select email from public.gmail_accounts limit 1`;
} catch (error) {
  console.error(`Connexion refusée, rien n’a été enregistré : ${error.message}`);
  process.exit(1);
} finally { await sql.end(); }

const line = `DATABASE_PASSWORD=${password}`;
await writeFile(file, /^DATABASE_PASSWORD=.*$/m.test(text) ? text.replace(/^DATABASE_PASSWORD=.*$/m, () => line) : `${text.trimEnd()}\n${line}\n`);
console.log("La base répond et le mot de passe est enregistré dans .env.local.");
