"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Folder, FolderPlus, Trash2, Inbox, Mail, Paperclip, PenLine, RefreshCw, Reply, Search, Send, X } from "lucide-react";
import MailBody from "@/components/mail-body";

type Summary = { id: string; from: string; to: string; subject: string; snippet: string; date: string; unread: boolean; folderId: string | null };
type FolderInfo = { id: string; name: string; count: number };
type View = "inbox" | "sent" | { folder: string };
type Full = Summary & { html: string; body: string; replyTo: string; attachments: { name: string; size: number }[] };
type Draft = { to: string; subject: string; body: string; replyToId?: string };

const sender = (s: string) => s.replace(/<[^>]*>/, "").replace(/"/g, "").trim() || s.replace(/[<>]/g, "");
const mailAddress = (s: string) => s.match(/<([^>]+)>/)?.[1] || "";
const fullDate = (s: string) => new Date(s).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Comme dans Gmail : l'heure aujourd'hui, le jour cette année, la date complète avant.
function shortDate(s: string) {
  const d = new Date(s), today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("fr-FR", d.getFullYear() === today.getFullYear() ? { day: "numeric", month: "short" } : { day: "2-digit", month: "2-digit", year: "numeric" });
}
const fileSize = (n: number) => n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} Ko` : `${(n / 1_000_000).toFixed(1).replace(".", ",")} Mo`;
async function call(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Erreur inconnue");
  return data;
}

export default function Mailbox({ accounts, show, onSent }: { accounts: { email: string }[]; show: (message: string) => void; onSent: () => void }) {
  const [chosen, setChosen] = useState(""), [view, setView] = useState<View>("inbox"), [search, setSearch] = useState(""), [q, setQ] = useState("");
  const [messages, setMessages] = useState<Summary[]>([]), [folders, setFolders] = useState<FolderInfo[]>([]), [limit, setLimit] = useState(25), [hasMore, setHasMore] = useState(false), [open, setOpen] = useState<Full | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null), [loading, setLoading] = useState(false), [syncing, setSyncing] = useState(false), [sending, setSending] = useState(false), [error, setError] = useState("");
  const [newFolder, setNewFolder] = useState<string | null>(null), [confirmDelete, setConfirmDelete] = useState("");
  const [checked, setChecked] = useState<string[]>([]), [removing, setRemoving] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null), [over, setOver] = useState<string | null>(null);
  const dragged = useRef<string[]>([]);
  const account = accounts.find(a => a.email === chosen)?.email || accounts[0]?.email || "";
  const box = typeof view === "string" ? view : "folder", folderId = typeof view === "string" ? "" : view.folder;
  // Ignore les réponses arrivées après un changement de compte, de dossier ou de recherche.
  const latest = useRef(0), opened = useRef(""), nextPage = useRef("");

  // Affiche ce qui est en base (immédiat).
  const showStored = useCallback(async (request: number) => {
    const data = await call(`/api/mail?${new URLSearchParams({ account, box, folder: folderId, limit: String(limit) })}`);
    if (request !== latest.current) return;
    setFolders(data.folders);
    if (!q) { setMessages(data.messages); setHasMore(data.hasMore); }
  }, [account, box, folderId, limit, q]);

  // Puis demande à Gmail les nouveautés et rafraîchit l'affichage.
  const sync = useCallback(async (request: number, pageToken = "") => {
    if (box === "folder") return;
    setSyncing(true);
    try {
      const data = await call("/api/mail/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account, box, pageToken, q }) });
      if (request !== latest.current) return;
      if (pageToken || !nextPage.current) nextPage.current = data.nextPageToken;
      if (q) setMessages(previous => pageToken ? [...previous, ...data.messages] : data.messages);
      else await showStored(request);
    } finally { if (request === latest.current) setSyncing(false); }
  }, [account, box, q, showStored]);

  const load = useCallback(async () => {
    if (!account) return;
    const request = ++latest.current;
    setError(""); setLoading(true); setSyncing(false);
    try {
      await showStored(request);
      if (request === latest.current && !q) setLoading(false);
      await sync(request);
    } catch (e) { if (request === latest.current) setError((e as Error).message); }
    finally { if (request === latest.current) setLoading(false); }
  }, [account, q, showStored, sync]);

  useEffect(() => { setMessages([]); setLimit(25); setHasMore(false); setOpen(null); setChecked([]); opened.current = ""; nextPage.current = ""; }, [account, box, folderId, q]);
  useEffect(() => { load(); }, [load]);
  // Nouveaux mails : vérification chaque minute tant que l'onglet est ouvert.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const more = async () => {
    try {
      if (box !== "folder" && nextPage.current) await sync(latest.current, nextPage.current);
      if (!q) setLimit(n => n + 25);
    } catch (e) { show((e as Error).message); }
  };
  const read = async (id: string) => {
    setDraft(null);
    opened.current = id;
    try {
      const message = await call(`/api/mail?${new URLSearchParams({ account, id })}`);
      if (opened.current !== id) return;
      setOpen(message); window.scrollTo({ top: 0 });
      setMessages(list => list.map(m => m.id === id ? { ...m, unread: false } : m));
    } catch (e) { show((e as Error).message); }
  };
  const back = () => { opened.current = ""; setOpen(null); setDraft(null); };
  const change = async (path: string, method: string, body: unknown, done: string) => {
    try {
      await call(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      show(done);
      await showStored(latest.current);
      return true;
    } catch (e) { show((e as Error).message); return false; }
  };
  // target vide : retour dans « Reçus » ou « Envoyés ».
  const move = async (ids: string[], target: string) => {
    setMenu(null);
    const name = folders.find(f => f.id === target)?.name;
    const label = ids.length > 1 ? `${ids.length} mails` : "Mail";
    if (!ids.length || !await change("/api/mail", "PATCH", { account, ids, folderId: target || null }, name ? `${label} → ${name}` : `${label} retiré${ids.length > 1 ? "s" : ""} du dossier`)) return;
    setChecked(list => list.filter(id => !ids.includes(id)));
    if (q) setMessages(list => list.map(m => ids.includes(m.id) ? { ...m, folderId: target || null } : m));
    if (open && ids.includes(open.id)) { if (q) setOpen({ ...open, folderId: target || null }); else back(); }
  };
  // Si le mail saisi fait partie de la sélection, toute la sélection suit.
  const targets = (id: string) => checked.includes(id) ? messages.filter(m => checked.includes(m.id)).map(m => m.id).slice(0, 100) : [id];
  const dropZone = (key: string, target: string) => ({
    onDragOver: (e: React.DragEvent) => { if (dragged.current.length) { e.preventDefault(); setOver(key); } },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const ids = dragged.current; dragged.current = []; move(ids, target); },
  });
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("click", close); window.addEventListener("scroll", close, true); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("scroll", close, true); window.removeEventListener("keydown", key); };
  }, [menu]);
  const remove = async (ids: string[]) => {
    setRemoving(true);
    const done = await change("/api/mail", "DELETE", { account, ids }, ids.length > 1 ? `${ids.length} mails mis à la corbeille Gmail` : "Mail mis à la corbeille Gmail");
    // En cas d'échec partiel, la liste est relue pour refléter ce qui reste.
    if (done) {
      setMessages(list => list.filter(m => !ids.includes(m.id)));
      setChecked(list => list.filter(id => !ids.includes(id)));
      if (open && ids.includes(open.id)) back();
    } else await showStored(latest.current).catch(() => {});
    setRemoving(false);
  };
  const createFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newFolder?.trim() && await change("/api/mail/folders", "POST", { name: newFolder }, "Dossier créé")) setNewFolder(null);
  };
  // Deux clics pour supprimer : le premier demande confirmation.
  const deleteFolder = async (id: string) => {
    if (confirmDelete !== id) { setConfirmDelete(id); return; }
    setConfirmDelete("");
    if (await change("/api/mail/folders", "DELETE", { id }, "Dossier supprimé") && folderId === id) go("inbox");
  };
  const go = (target: View) => { back(); setSearch(""); setQ(""); setView(target); };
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

  const selection = messages.filter(m => checked.includes(m.id)).map(m => m.id).slice(0, 100);
  const composer = draft && <form className="compose" onSubmit={send}>
    <div className="modalhead"><h2>{draft.replyToId ? "Répondre" : "Nouveau message"}</h2><button type="button" className="iconbtn" aria-label="Fermer" onClick={() => setDraft(null)}><X /></button></div>
    <p className="muted">De : {account}</p>
    <div className="field"><label htmlFor="mail-to">À</label><input id="mail-to" required placeholder="adresse@exemple.fr" value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></div>
    <div className="field"><label htmlFor="mail-subject">Objet</label><input id="mail-subject" required value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></div>
    <div className="field"><label htmlFor="mail-body">Message</label><textarea id="mail-body" required autoFocus={!!draft.replyToId} maxLength={10000} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></div>
    <div><button className="btn primary" disabled={sending}><Send />{sending ? "Envoi…" : "Envoyer"}</button></div>
  </form>;

  return <>
    <div className="maillayout">
    <aside className="mailside">
      <button className="btn primary" onClick={() => { back(); setDraft({ to: "", subject: "", body: "" }); }}><PenLine />Nouveau message</button>
      <select className="btn" aria-label="Compte Gmail" value={account} onChange={e => { setDraft(null); setChosen(e.target.value); }}>{accounts.map(a => <option key={a.email}>{a.email}</option>)}</select>
      <nav aria-label="Dossiers de la messagerie">
        <button {...dropZone("inbox", "")} className={`mailnav ${view === "inbox" ? "on" : ""} ${over === "inbox" ? "drop" : ""}`} onClick={() => go("inbox")}><Inbox /><span>Reçus</span></button>
        <button className={`mailnav ${view === "sent" ? "on" : ""}`} onClick={() => go("sent")}><Send /><span>Envoyés</span></button>
        <p className="eyebrow">Dossiers</p>
        {folders.map(f => <div className="mailfolder" key={f.id}>
          <button {...dropZone(f.id, f.id)} className={`mailnav ${folderId === f.id ? "on" : ""} ${over === f.id ? "drop" : ""}`} onClick={() => go({ folder: f.id })}><Folder /><span>{f.name}</span><small>{f.count || ""}</small></button>
          <button className={`iconbtn ${confirmDelete === f.id ? "confirm" : ""}`} aria-label={`Supprimer le dossier ${f.name}`} onClick={() => deleteFolder(f.id)} onBlur={() => setConfirmDelete("")}>{confirmDelete === f.id ? "Supprimer ?" : <Trash2 />}</button>
        </div>)}
        {newFolder === null ? <button className="mailnav" onClick={() => setNewFolder("")}><FolderPlus /><span>Nouveau dossier</span></button>
          : <form className="newfolder" onSubmit={createFolder}><input autoFocus aria-label="Nom du dossier" placeholder="Nom puis Entrée" maxLength={40} value={newFolder} onChange={e => setNewFolder(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setNewFolder(null); }} /></form>}
      </nav>
    </aside>
    <div className="mailmain">
    <div className="mailbar">
      {box !== "folder" && <form className="search" onSubmit={e => { e.preventDefault(); back(); setQ(search.trim()); }}><Search /><input aria-label="Rechercher dans les mails" placeholder="Rechercher puis Entrée" value={search} onChange={e => setSearch(e.target.value)} /></form>}
      <button className="btn" disabled={loading || syncing} onClick={() => load()}><RefreshCw />{syncing ? "Vérification…" : "Actualiser"}</button>
    </div>
    <section className="card mailcard">
      {open ? <article>
        <div className="mailtoolbar"><button className="btn" onClick={back}><ArrowLeft />Retour</button><button className="btn" onClick={() => reply(open)}><Reply />Répondre</button><button className="btn danger" disabled={removing} onClick={() => remove([open.id])}><Trash2 />Supprimer</button><select className="btn" aria-label="Classer dans un dossier" value={open.folderId || ""} onChange={e => move([open.id], e.target.value)}><option value="">{open.folderId ? "Retirer du dossier" : "Classer dans…"}</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
        <div className="mailread">
          <h2 className="mailtitle">{open.subject || "(sans objet)"}</h2>
          <div className="mailfrom">
            <span className="smallavatar">{(sender(open.from)[0] || "?").toUpperCase()}</span>
            <div><strong>{sender(open.from)}</strong> {mailAddress(open.from) && <span className="muted">&lt;{mailAddress(open.from)}&gt;</span>}<br /><span className="muted">À : {open.to}</span></div>
            <time className="muted">{fullDate(open.date)}</time>
          </div>
          <div className="mailcontent"><MailBody key={open.id} html={open.html} text={open.body} title={open.subject || "Message"} /></div>
          {!!open.attachments.length && <div className="mailfiles">
            <p className="muted">{open.attachments.length} pièce(s) jointe(s) · à ouvrir dans Gmail</p>
            {open.attachments.map((file, i) => <span className="pill" key={i}><Paperclip size={14} />{file.name} · {fileSize(file.size)}</span>)}
          </div>}
          {!draft && <button className="btn" onClick={() => reply(open)}><Reply />Répondre</button>}
        </div>
        {composer}
      </article> : composer || <div>
        {error && <p className="muted mailnote">{error}</p>}
        {!!messages.length && <div className="mailselect">
          <label><input type="checkbox" checked={selection.length === Math.min(messages.length, 100)} onChange={e => setChecked(e.target.checked ? messages.slice(0, 100).map(m => m.id) : [])} />Tout sélectionner</label>
          {!!selection.length && <button className="btn danger" disabled={removing} onClick={() => remove(selection)}><Trash2 />{removing ? "Suppression…" : `Supprimer (${selection.length})`}</button>}
        </div>}
        {messages.map(m => <div className="mailitem" key={m.id} draggable
          onDragStart={e => { dragged.current = targets(m.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", m.subject); setMenu(null); }}
          onDragEnd={() => { dragged.current = []; setOver(null); }}
          onContextMenu={e => { e.preventDefault(); setMenu({ x: Math.max(8, Math.min(e.clientX, window.innerWidth - 250)), y: Math.max(8, Math.min(e.clientY, window.innerHeight - 90 - 38 * (folders.length + 1))), ids: targets(m.id) }); }}>
        <input type="checkbox" aria-label={`Sélectionner ${m.subject || "(sans objet)"}`} checked={checked.includes(m.id)} onChange={e => setChecked(e.target.checked ? [...checked, m.id] : checked.filter(id => id !== m.id))} />
        <button className={`mailrow ${m.unread ? "unread" : ""}`} onClick={() => read(m.id)}>
          <span className="mailwho">{box === "sent" || (mailAddress(m.from) || m.from).toLowerCase() === account ? `À : ${sender(m.to)}` : sender(m.from)}</span>
          <span className="mailline">{m.folderId && box !== "folder" && <em>{folders.find(f => f.id === m.folderId)?.name}</em>}<b>{m.subject || "(sans objet)"}</b><span> – {m.snippet}</span></span>
          <time>{shortDate(m.date)}</time>
        </button>
        <button className="iconbtn" aria-label={`Supprimer ${m.subject || "(sans objet)"}`} title="Mettre à la corbeille" disabled={removing} onClick={() => remove([m.id])}><Trash2 /></button>
        </div>)}
        {(loading || syncing) && !messages.length && <p className="muted mailnote">Chargement…</p>}
        {!loading && !syncing && !error && !messages.length && <p className="muted mailnote">Aucun message.</p>}
        {!loading && !syncing && !!messages.length && (hasMore || (box !== "folder" && !!nextPage.current)) && <button className="btn mailnote" onClick={more}>Voir plus</button>}
      </div>}
    </section>
    </div>
    </div>
    {menu && <div className="mailmenu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
      <p className="eyebrow">Déplacer vers{menu.ids.length > 1 ? ` (${menu.ids.length} mails)` : ""}</p>
      {folders.filter(f => f.id !== folderId).map(f => <button role="menuitem" className="mailnav" key={f.id} onClick={() => move(menu.ids, f.id)}><Folder /><span>{f.name}</span></button>)}
      {!folders.length && <p className="muted mailnote">Créez d’abord un dossier.</p>}
      {(box === "folder" || messages.some(m => menu.ids.includes(m.id) && m.folderId)) && <button role="menuitem" className="mailnav" onClick={() => move(menu.ids, "")}><Inbox /><span>Retirer du dossier</span></button>}
      <button role="menuitem" className="mailnav trash" onClick={() => { setMenu(null); remove(menu.ids); }}><Trash2 /><span>Supprimer</span></button>
    </div>}
  </>;
}
