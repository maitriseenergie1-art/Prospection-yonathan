import { db, errorResponse, HttpError, json, now, requireOwner, uid } from "@/lib/server";

export async function POST(request: Request) {
  try {
    const owner = await requireOwner(request);
    const p = await request.json() as { name?: string; subject?: string; body?: string; contactIds?: string[]; gmailEmail?: string; dailyCap?: number; minMinutes?: number; maxMinutes?: number; startHour?: number; endHour?: number; timezone?: string };
    const name = String(p.name || "").trim().slice(0, 120), subject = String(p.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200), body = String(p.body || "").trim().slice(0, 10000);
    if (!name || !subject || !body) throw new HttpError(400, "Nom, objet et message requis");
    const ids = [...new Set(Array.isArray(p.contactIds) ? p.contactIds : [])].slice(0, 2000);
    if (!ids.length) throw new HttpError(400, "Sélectionnez au moins un contact");
    const dailyCap = Math.max(1, Math.min(100, Number(p.dailyCap) || 20));
    const minMinutes = Math.max(5, Math.min(1440, Number(p.minMinutes) || 15));
    const maxMinutes = Math.max(minMinutes, Math.min(1440, Number(p.maxMinutes) || 35));
    const startHour = Math.max(0, Math.min(22, Number(p.startHour) || 9));
    const endHour = Math.max(startHour + 1, Math.min(24, Number(p.endHour) || 18));
    const timezone = String(p.timezone || "Asia/Jerusalem");
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { throw new HttpError(400, "Fuseau horaire invalide"); }
    const d = db(), id = uid();
    const requestedEmail = String(p.gmailEmail || "").trim().toLowerCase();
    const account = requestedEmail
      ? await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND lower(email)=?").bind(owner, requestedEmail).first<{ email: string }>()
      : await d.prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
    if (requestedEmail && !account) throw new HttpError(400, "Compte Gmail expéditeur non connecté");
    await d.prepare("INSERT INTO campaigns (id,owner_id,name,subject,body,status,daily_cap,min_minutes,max_minutes,start_hour,end_hour,timezone,next_send_at,created_at,gmail_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, owner, name, subject, body, "draft", dailyCap, minMinutes, maxMinutes, startHour, endHour, timezone, null, now(), account?.email || null).run();
    let selected = 0;
    for (const contactId of ids) {
      const c = await d.prepare("SELECT id FROM contacts WHERE id=? AND owner_id=? AND status<>'opted_out'").bind(contactId, owner).first();
      if (c) { await d.prepare("INSERT OR IGNORE INTO campaign_recipients (id,campaign_id,contact_id,status) VALUES (?,?,?,?)").bind(uid(), id, contactId, "pending").run(); selected++; }
    }
    if (!selected) { await d.prepare("DELETE FROM campaigns WHERE id=?").bind(id).run(); throw new HttpError(400, "Aucun contact éligible"); }
    return json({ id, selected }, 201);
  } catch (e) { return errorResponse(e); }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwner(request);
    const { id, status } = await request.json() as { id?: string; status?: string };
    if (!id || !["active", "paused"].includes(status || "")) throw new HttpError(400, "Action invalide");
    if (status === "active") {
      const campaign = await db().prepare("SELECT gmail_email FROM campaigns WHERE id=? AND owner_id=?").bind(id, owner).first<{ gmail_email: string | null }>();
      if (!campaign) throw new HttpError(404, "Campagne introuvable");
      const account = campaign.gmail_email
        ? await db().prepare("SELECT email FROM gmail_accounts WHERE owner_id=? AND email=?").bind(owner, campaign.gmail_email).first()
        : await db().prepare("SELECT email FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC LIMIT 1").bind(owner).first<{ email: string }>();
      if (!account) throw new HttpError(400, "Connectez Gmail avant d’activer la campagne");
      if (!campaign.gmail_email) await db().prepare("UPDATE campaigns SET gmail_email=? WHERE id=? AND owner_id=?").bind(account.email, id, owner).run();
    }
    await db().prepare("UPDATE campaigns SET status=?, next_send_at=CASE WHEN ?='active' THEN COALESCE(next_send_at,?) ELSE next_send_at END WHERE id=? AND owner_id=?")
      .bind(status, status, now(), id, owner).run();
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
