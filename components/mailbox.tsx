"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Inbox, Mail, PenLine, RefreshCw, Reply, Search, Send, X } from "lucide-react";

type Summary = { id: string; from: string; to: string; subject: string; snippet: string; date: string; unread: boolean };
type Full = Summary & { body: string; replyTo: string; attachments: string[] };
type Draft = { to: string; subject: string; body: string; replyToId?: string };

const when = (s: string) => new Date(s).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const sender = (s: string) => s.replace(/<[^>]*>/, "").replace(/"/g, "").trim() || s.replace(/[<>]/g, "");
async function call(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Erreur inconnue");
  return data;
}

export default function Mailbox({ accounts, show, onSent }: { accounts: { email: string }[]; show: (message: string) => void; onSent: () => void }) {
  const [chosen, setChosen] = useState(""), [box, setBox] = useState<"inbox" | "sent">("inbox"), [search, setSearch] = useState(""), [q, setQ] = useState("");
  const [messages, setMessages] = useState<Summary[]>([]), [next, setNext] = useState(""), [open, setOpen] = useState<Full | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null), [loading, setLoading] = useState(false), [sending, setSending] = useState(false), [error, setError] = useState("");
  const account = accounts.find(a => a.email === chosen)?.email || accounts[0]?.email || "";
  // Ignore les réponses arrivées après un changement de compte, de dossier ou de recherche.
  const latest = useRef(0);

  const load = useCallback(async (pageToken = "") => {
    if (!account) return;
    const request = ++latest.current;
    setLoading(true); setError("");
    try {
      const data = await call(`/api/mail?${new URLSearchParams({ account, box, q, pageToken })}`);
      if (request !== latest.current) return;
      setMessages(previous => pageToken ? [...previous, ...data.messages] : data.messages);
      setNext(data.nextPageToken);
    } catch (e) { if (request === latest.current) setError((e as Error).message); }
    finally { if (request === latest.current) setLoading(false); }
  }, [account, box, q]);

  useEffect(() => { setMessages([]); setNext(""); setOpen(null); load(); }, [load]);
  // Nouveaux mails : actualisation chaque minute tant que l'onglet est ouvert.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const read = async (id: string) => {
    setDraft(null);
    try { setOpen(await call(`/api/mail?${new URLSearchParams({ account, id })}`)); } catch (e) { show((e as Error).message); }
  };
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    try {
      await call("/api/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account, ...draft }) });
      setDraft(null); show("Email envoyé"); onSent(); load();
    } catch (e) { show((e as Error).message); }
    finally { setSending(false); }
  };
  const reply = (m: Full) => setDraft({ to: m.replyTo, subject: /^re\s*:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, body: "", replyToId: m.id });

  if (!account) return <section className="card"><div className="empty"><div className="empty-icon"><Mail /></div><h3>Reliez votre boîte Gmail</h3><p>Google vous demande une fois d’autoriser l’envoi et la lecture. Vos mails apparaîtront ensuite ici.</p><a className="btn primary" href="/api/google/start" target="_top"><Mail />Connecter Gmail</a></div></section>;

  return <>
    <div className="mailbar">
      <button className="btn primary" onClick={() => setDraft({ to: "", subject: "", body: "" })}><PenLine />Nouveau message</button>
      <select className="btn" aria-label="Compte Gmail" value={account} onChange={e => { setDraft(null); setChosen(e.target.value); }}>{accounts.map(a => <option key={a.email}>{a.email}</option>)}</select>
      <button className={`btn ${box === "inbox" ? "on" : ""}`} onClick={() => setBox("inbox")}><Inbox />Reçus</button>
      <button className={`btn ${box === "sent" ? "on" : ""}`} onClick={() => setBox("sent")}><Send />Envoyés</button>
      <form className="search" onSubmit={e => { e.preventDefault(); setQ(search.trim()); }}><Search /><input placeholder="Rechercher puis Entrée" value={search} onChange={e => setSearch(e.target.value)} /></form>
      <button className="btn" disabled={loading} onClick={() => load()}><RefreshCw />Actualiser</button>
    </div>
    <section className="card inbox">
      <div className="threadlist maillist">
        {error && <p className="muted mailnote">{error}</p>}
        {messages.map(m => <button className={`threaditem ${open?.id === m.id ? "selected" : ""} ${m.unread ? "unread" : ""}`} key={m.id} onClick={() => read(m.id)}>
          <span className="mailsummary"><strong>{box === "sent" ? `À : ${sender(m.to)}` : sender(m.from)}</strong><span>{m.subject || "(sans objet)"}</span><p>{m.snippet}</p><small className="muted">{when(m.date)}</small></span>
        </button>)}
        {loading && <p className="muted mailnote">Chargement…</p>}
        {!loading && !error && !messages.length && <p className="muted mailnote">Aucun message.</p>}
        {next && !loading && <button className="btn mailnote" onClick={() => load(next)}>Voir plus</button>}
      </div>
      <div className="threadview">
        {draft ? <form className="compose" onSubmit={send}>
          <div className="modalhead"><h2>{draft.replyToId ? "Répondre" : "Nouveau message"}</h2><button type="button" className="iconbtn" aria-label="Fermer" onClick={() => setDraft(null)}><X /></button></div>
          <p className="muted">De : {account}</p>
          <div className="field"><label htmlFor="mail-to">À</label><input id="mail-to" required placeholder="adresse@exemple.fr" value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></div>
          <div className="field"><label htmlFor="mail-subject">Objet</label><input id="mail-subject" required value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></div>
          <div className="field"><label htmlFor="mail-body">Message</label><textarea id="mail-body" required maxLength={10000} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></div>
          <div><button className="btn primary" disabled={sending}><Send />{sending ? "Envoi…" : "Envoyer"}</button></div>
        </form> : open ? <>
          <div className="threadhead"><div><h3>{open.subject || "(sans objet)"}</h3><span className="muted">De {open.from} · À {open.to} · {when(open.date)}</span></div><button className="btn" onClick={() => reply(open)}><Reply />Répondre</button></div>
          <div className="mailbody">{open.body}</div>
          {!!open.attachments.length && <p className="muted mailnote">Pièces jointes (à ouvrir dans Gmail) : {open.attachments.join(", ")}</p>}
        </> : <div className="empty"><div className="empty-icon"><Mail /></div><h3>Sélectionnez un message</h3><p>Ou rédigez-en un nouveau.</p></div>}
      </div>
    </section>
  </>;
}
