import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";

const text = await readFile(new URL("../.env.local", import.meta.url), "utf8");
const previous = await readFile(new URL("../.env.netlify", import.meta.url), "utf8").catch(() => "");
const priorValues = Object.fromEntries(previous.split(/\r?\n/).filter(line => line && !line.startsWith("#")).map(line => {
  const separator = line.indexOf("=");
  return [line.slice(0, separator), line.slice(separator + 1)];
}));
const values = Object.fromEntries(text.split(/\r?\n/).filter(line => line && !line.startsWith("#")).map(line => {
  const separator = line.indexOf("=");
  return [line.slice(0, separator), line.slice(separator + 1)];
}));
if (!values.DATABASE_PASSWORD) throw new Error("Ajoutez DATABASE_PASSWORD dans .env.local avant de préparer le déploiement.");
if (!values.SUPABASE_URL || !values.SUPABASE_ANON_KEY || !values.ALLOWED_EMAIL) throw new Error("Configuration Supabase incomplète.");

const ref = new URL(values.SUPABASE_URL).hostname.split(".")[0];
const databaseUrl = `postgresql://postgres.${ref}:${encodeURIComponent(values.DATABASE_PASSWORD)}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres`;
const deployment = {
  DATABASE_URL: databaseUrl,
  SUPABASE_URL: values.SUPABASE_URL,
  SUPABASE_ANON_KEY: values.SUPABASE_ANON_KEY,
  ALLOWED_EMAIL: values.ALLOWED_EMAIL,
  APP_SECRET: values.APP_SECRET || priorValues.APP_SECRET || randomBytes(32).toString("hex"),
  ACCESS_CODE: values.ACCESS_CODE || "Jordan",
  MCP_TOKEN: values.MCP_TOKEN || priorValues.MCP_TOKEN || randomBytes(32).toString("hex"),
};
const lines = Object.entries(deployment).map(([key, value]) => `${key}=${value}`).join("\n") + "\n";
await writeFile(new URL("../.env.netlify", import.meta.url), lines, { mode: 0o600 });
console.log("Variables de déploiement préparées dans .env.netlify (fichier ignoré par Git).");
