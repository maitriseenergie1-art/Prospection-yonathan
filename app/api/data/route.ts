import { db, errorResponse, json, requireOwner } from "@/lib/server";

export async function GET() {
  try {
    const owner = await requireOwner(); const d = db();
    const [contacts, campaigns, recipients, messages, accounts] = await Promise.all([
      d.prepare("SELECT * FROM contacts WHERE owner_id=? ORDER BY created_at DESC LIMIT 2000").bind(owner).all(),
      d.prepare("SELECT * FROM campaigns WHERE owner_id=? ORDER BY created_at DESC LIMIT 200").bind(owner).all(),
      d.prepare("SELECT r.* FROM campaign_recipients r JOIN campaigns c ON c.id=r.campaign_id WHERE c.owner_id=? LIMIT 5000").bind(owner).all(),
      d.prepare("SELECT * FROM messages WHERE owner_id=? ORDER BY sent_at DESC LIMIT 1000").bind(owner).all(),
      d.prepare("SELECT email, connected_at, last_sync_at FROM gmail_accounts WHERE owner_id=? ORDER BY connected_at DESC").bind(owner).all(),
    ]);
    return json({ contacts: contacts.results, campaigns: campaigns.results, recipients: recipients.results, messages: messages.results, accounts: accounts.results, account: accounts.results[0] || null });
  } catch (e) { return errorResponse(e); }
}
