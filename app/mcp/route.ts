import { db, errorResponse, HttpError, requireOwner, now, uid } from "@/lib/server";
import { sendOne, syncInbox } from "@/lib/gmail";

const specs = [
  { name: "crm_status", description: "Lire les contacts, campagnes et statistiques du CRM Jordan.", inputSchema: { type: "object", properties: {} } },
  { name: "create_campaign", description: "Préparer une campagne en brouillon pour des contacts existants. Aucun email n'est envoyé.", inputSchema: { type: "object", properties: { name: { type: "string" }, subject: { type: "string" }, body: { type: "string" }, gmailEmail: { type: "string", description: "Compte Gmail expéditeur déjà connecté" }, contactEmails: { type: "array", items: { type: "string" } } }, required: ["name", "subject", "body", "contactEmails"] } },
  { name: "set_campaign_status", description: "Activer ou suspendre une campagne existante.", inputSchema: { type: "object", properties: { campaignId: { type: "string" }, status: { type: "string", enum: ["active", "paused"] } }, required: ["campaignId", "status"] } },
  { name: "run_due_campaign", description: "Envoyer au plus un email dû, dans les limites et horaires de la campagne.", inputSchema: { type: "object", properties: {} } },
  { name: "sync_inbox", description: "Synchroniser les réponses Gmail des contacts importés.", inputSchema: { type: "object", properties: {} } },
];
function rpc(id: unknown, result: unknown) { return Response.json({ jsonrpc: "2.0", id, result }, { headers: { "Cache-Control": "no-store" } }); }
function output(data: unknown) { return { content: [{ type: "text", text: JSON.stringify(data) }] }; }
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
// Pas de flux serveur : le transport HTTP impose alors de répondre 405.
export function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
export async function POST(request: Request) {
  let id: unknown = null;
  try {
    const owner = await requireOwner(request, false);
    const p = await request.json() as { jsonrpc?: string; id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown>; protocolVersion?: string } };
    id = p.id ?? null;
    if (p.method?.startsWith("notifications/")) return new Response(null, { status: 202 });
    if (p.method === "initialize") {
      const requested = p.params?.protocolVersion || "";
      return rpc(id, { protocolVersion: VERSIONS.includes(requested) ? requested : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "prospection", version: "1.0.0" } });
    }
    if (p.method === "ping") return rpc(id, {});
    if (p.method === "server/discover") return rpc(id, { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } });
    if (p.method === "tools/list") return rpc(id, { tools: specs });
    if (p.method !== "tools/call") throw new HttpError(400, "Méthode inconnue");
    const name = p.params?.name, args = p.params?.arguments || {}, d = db();
    if (name === "crm_status") {
      const [contacts, campaigns, accounts, sent, received] = await Promise.all([
        d.prepare("SELECT id,email,first_name,last_name,company,status FROM contacts WHERE owner_id=? LIMIT 1000").bind(owner).all(),
        d.prepare("SELECT id,name,status,next_send_at,gmail_email FROM campaigns WHERE owner_id=? LIMIT 100").bind(owner).all(),
        d.prepare("SELECT email,connected_at,last_sync_at FROM gmail_accounts WHERE owner_id=?").bind(owner).all(),
        d.prepare("SELECT COUNT(*) AS n FROM messages WHERE owner_id=? AND direction='outbound'").bind(owner).first(),
        d.prepare("SELECT COUNT(*) AS n FROM messages WHERE owner_id=? AND direction='inbound'").bind(owner).first(),
      ]);
      return rpc(id, output({ contacts: contacts.results, campaigns: campaigns.results, gmailAccounts: accounts.results, sent, received }));
    }
    if (name === "run_due_campaign") return rpc(id, output(await sendOne(owner)));
    if (name === "sync_inbox") return rpc(id, output(await syncInbox(owner)));
    if (name === "create_campaign") {
      const title = String(args.name || "").trim().slice(0, 120), subject = String(args.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200), body = String(args.body || "").trim().slice(0, 10000);
      const emails = Array.isArray(args.contactEmails) ? args.contactEmails.map(String).slice(0, 2000) : [];
      if (!title || !subject || !body || !emails.length) throw new HttpError(400, "Paramètres incomplets");
      const requestedEmail = String(args.gmailEmail || "").trim().toLowerCase();
      const account = requestedEmail
        ? await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND lower(email)=?").bind(owner, requestedEmail).first<{ email: string }>()
        : await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
      if (requestedEmail && !account) throw new HttpError(400, "Compte Gmail expéditeur non connecté");
      const campaignId = uid();
      await d.prepare("INSERT INTO campaigns (id,owner_id,name,subject,body,status,daily_cap,min_minutes,max_minutes,start_hour,end_hour,timezone,next_send_at,created_at,gmail_email) VALUES (?,?,?,?,?,'draft',20,15,35,9,18,'Asia/Jerusalem',NULL,?,?)")
        .bind(campaignId, owner, title, subject, body, now(), account?.email || null).run();
      let selected = 0;
      for (const email of emails) {
        const c = await d.prepare("SELECT id FROM contacts WHERE owner_id=? AND email=? AND status<>'opted_out'").bind(owner, email.toLowerCase().trim()).first<{ id: string }>();
        if (c) { await d.prepare("INSERT OR IGNORE INTO campaign_recipients (id,campaign_id,contact_id,status) VALUES (?,?,?,'pending')").bind(uid(), campaignId, c.id).run(); selected++; }
      }
      if (!selected) { await d.prepare("DELETE FROM campaigns WHERE id=?").bind(campaignId).run(); throw new HttpError(400, "Aucun contact éligible"); }
      return rpc(id, output({ campaignId, selected, status: "draft" }));
    }
    if (name === "set_campaign_status") {
      if (!["active", "paused"].includes(String(args.status))) throw new HttpError(400, "Statut invalide");
      if (args.status === "active") {
        const campaign = await d.prepare("SELECT gmail_email FROM campaigns WHERE owner_id=? AND id=?").bind(owner, String(args.campaignId || "")).first<{ gmail_email: string | null }>();
        if (!campaign) throw new HttpError(404, "Campagne introuvable");
        const a = campaign.gmail_email
          ? await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, campaign.gmail_email).first<{ email: string }>()
          : await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
        if (!a) throw new HttpError(400, "Gmail non connecté");
        if (!campaign.gmail_email) await d.prepare("UPDATE campaigns SET gmail_email=? WHERE owner_id=? AND id=?").bind(a.email, owner, String(args.campaignId || "")).run();
      }
      await d.prepare("UPDATE campaigns SET status=?,next_send_at=CASE WHEN ?='active' THEN COALESCE(next_send_at,?) ELSE next_send_at END WHERE owner_id=? AND id=?")
        .bind(args.status, args.status, now(), owner, String(args.campaignId || "")).run();
      return rpc(id, output({ ok: true }));
    }
    throw new HttpError(404, "Outil inconnu");
  } catch (e) {
    // Un jeton refusé doit rester un 401 HTTP pour que le client le signale.
    if (e instanceof HttpError && e.status === 401) return errorResponse(e);
    const response = errorResponse(e); const data = await response.json() as { error: string };
    return rpc(id, { content: [{ type: "text", text: data.error }], isError: true });
  }
}
