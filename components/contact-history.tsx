"use client";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";
import MailBody from "@/components/mail-body";

type Entry = { id: string; gmailId: string; account: string; direction: "inbound" | "outbound"; date: string; subject: string; text: string; full: boolean; campaign: string; variant: string };
type History = { contact: { email: string; first_name: string; last_name: string; company: string }; warning: string; entries: Entry[]; planned: { name: string; status: string; campaignStatus: string; error: string }[] };

const when = (s: string) => new Date(s).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
function delay(from: string, to: string) {
  const minutes = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} jours`;
}
// Résumé en une phrase : où en est-on avec ce contact ?
function situation(entries: Entry[]) {
  const last = entries[entries.length - 1], sent = entries.find(e => e.direction === "outbound");
  if (!last) return "Aucun échange pour le moment.";
  if (!sent) return "Ce contact vous a écrit, vous ne lui avez encore rien envoyé.";
  const reply = entries.find(e => e.direction === "inbound" && e.date > sent.date);
  if (last.direction === "inbound") return `A répondu il y a ${delay(last.date, new Date().toISOString())} : à vous de répondre.`;
  if (reply) return `A déjà répondu. Dernier envoi de votre part il y a ${delay(last.date, new Date().toISOString())}.`;
  return `Pas de réponse depuis votre dernier envoi, il y a ${delay(last.date, new Date().toISOString())}.`;
}

function Item({ entry }: { entry: Entry }) {
  const [full, setFull] = useState<{ html: string; body: string } | null>(null), [error, setError] = useState("");
  // Les mails retrouvés dans Gmail ne sont téléchargés qu'à l'ouverture.
  const load = async () => {
    if (entry.full || full || !entry.gmailId) return;
    try {
      const r = await fetch(`/api/mail?${new URLSearchParams({ account: entry.account, id: entry.gmailId })}`), data = await r.json();
      if (!r.ok) throw Error(data.error);
      setFull(data); setError("");
    } catch (e) { setError((e as Error).message); }
  };
  const incoming = entry.direction === "inbound";
  return <details onToggle={e => { if (e.currentTarget.open) load(); }}>
    <summary>
      <span className="event-head"><strong>{incoming ? "Réponse reçue" : "Envoyé"}</strong><time>{when(entry.date)}</time></span>
      <span className="event-subject">{entry.subject || "(sans objet)"}</span>
      {(entry.campaign || entry.variant) && <span className="event-tags">{entry.campaign && <em>Campagne : {entry.campaign}</em>}{entry.variant && <em>Variante : {entry.variant}</em>}</span>}
      <span className="event-preview">{entry.text}</span>
    </summary>
    <div className="event-body">
      {error && <p className="muted">{error}</p>}
      {entry.full ? <MailBody html="" text={entry.text} title={entry.subject} /> : full ? <MailBody html={full.html} text={full.body} title={entry.subject} /> : !error && <p className="muted">Chargement…</p>}
    </div>
  </details>;
}

export default function ContactHistory({ contactId, onClose }: { contactId: string; onClose: () => void }) {
  const [data, setData] = useState<History | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setData(null); setError("");
    fetch(`/api/contacts/history?${new URLSearchParams({ id: contactId })}`).then(async r => { const body = await r.json(); if (!r.ok) throw Error(body.error); if (current) setData(body); }).catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [contactId]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const sent = data?.entries.filter(e => e.direction === "outbound").length || 0, received = (data?.entries.length || 0) - sent;
  const name = data && ([data.contact.first_name, data.contact.last_name].filter(Boolean).join(" ") || data.contact.email);
  return <div className="modalback" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="modal history" role="dialog" aria-modal="true" aria-label="Historique du contact">
      <div className="modalhead">
        <div><p className="eyebrow">Historique</p><h2>{name || "Chargement…"}</h2>{data && <span className="muted">{data.contact.email}{data.contact.company ? ` · ${data.contact.company}` : ""}</span>}</div>
        <button className="iconbtn" aria-label="Fermer" onClick={onClose} autoFocus><X /></button>
      </div>
      {error && <p className="notice problem">{error}</p>}
      {data && <>
        <div className="history-stats"><div><strong>{sent}</strong>Envoyés</div><div><strong>{received}</strong>Reçus</div></div>
        <p className="notice">{situation(data.entries)}</p>
        {data.warning && <p className="notice problem">{data.warning}</p>}
        <ol className="timeline">{data.entries.map((entry, i) => <li key={entry.id} className={entry.direction}>
          {i > 0 && <p className="gap">{delay(data.entries[i - 1].date, entry.date)} plus tard</p>}
          <span className="dotmark">{entry.direction === "inbound" ? <ArrowDownLeft /> : <ArrowUpRight />}</span>
          <Item entry={entry} />
        </li>)}</ol>
        {data.planned.map((p, i) => <p className="muted" key={i}>Campagne « {p.name} » : {p.status === "failed" ? `envoi en échec (${p.error})` : p.campaignStatus === "active" ? "envoi à venir" : "envoi non parti (campagne non active)"}.</p>)}
      </>}
    </div>
  </div>;
}
