type Recipient = { campaign_id: string; contact_id: string; status: string; variant: number | null };
type Message = { contact_id: string; campaign_id: string | null; direction: string; thread_id: string };

// Une réponse compte si elle arrive dans le fil Gmail de l'email envoyé par la campagne.
export default function VariantResults({ campaignId, variants, recipients, messages }: { campaignId: string; variants: string; recipients: Recipient[]; messages: Message[] }) {
  const labels = (JSON.parse(variants) as Array<{ label: string; subject: string }>);
  const threads = new Set(messages.filter(m => m.direction === "inbound").map(m => m.thread_id));
  const answered = new Set(messages.filter(m => m.campaign_id === campaignId && m.direction === "outbound" && threads.has(m.thread_id)).map(m => m.contact_id));
  return <div className="tablewrap variants"><table>
    <thead><tr><th>Variante</th><th>Envoyés</th><th>Réponses</th><th>Taux</th></tr></thead>
    <tbody>{labels.map((v, i) => {
      const sent = recipients.filter(r => r.campaign_id === campaignId && r.status === "sent" && r.variant === i);
      const replies = sent.filter(r => answered.has(r.contact_id)).length;
      return <tr key={i}><td title={v.subject}>{v.label || `Variante ${i + 1}`}</td><td>{sent.length}</td><td>{replies}</td><td>{sent.length ? `${Math.round(replies / sent.length * 100)} %` : "—"}</td></tr>;
    })}</tbody>
  </table></div>;
}
