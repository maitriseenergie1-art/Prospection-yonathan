"use client";
import { useEffect, useState } from "react";
import { Copy } from "lucide-react";

export default function McpConnect({ show }: { show: (message: string) => void }) {
  const [config, setConfig] = useState<{ url: string; token: string } | null>(null), [error, setError] = useState("");
  // Chargé à l'avance pour que la copie parte directement du clic (exigé par Safari).
  useEffect(() => {
    fetch("/api/mcp-config").then(async r => { const data = await r.json(); if (!r.ok) throw Error(data.error); setConfig(data); }).catch(e => setError((e as Error).message));
  }, []);
  const code = (token: string) => `claude mcp add --transport http --scope user prospection "${config?.url}" --header "Authorization: Bearer ${token}"`;
  const desktop = (token: string) => JSON.stringify({ mcpServers: { prospection: { command: "npx", args: ["-y", "mcp-remote", config?.url, "--header", "Authorization:${AUTH_HEADER}"], env: { AUTH_HEADER: `Bearer ${token}` } } } }, null, 2);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); show("Copié. Il ne reste qu’à coller."); } catch { show("Copie refusée par le navigateur"); }
  };
  const local = !!config && /\/\/(127\.0\.0\.1|localhost)[:/]/.test(config.url);

  return <div className="mcp">
    <h3>Connecter Claude (MCP)</h3>
    <p className="muted">Claude pourra consulter vos contacts et campagnes, préparer des brouillons, activer une campagne, envoyer les emails dus et synchroniser les réponses.</p>
    {error && <p className="notice problem">{error}</p>}
    {config && <>
      <div className="mcprow"><div><strong>Claude Code</strong><p className="muted">Collez dans un terminal, puis ouvrez une nouvelle session.</p></div><button className="btn primary" onClick={() => copy(code(config.token))}><Copy />Copier la commande</button></div>
      <pre>{code("••••••••")}</pre>
      <div className="mcprow"><div><strong>Application Claude (ordinateur)</strong><p className="muted">Réglages → Développeur → Modifier la configuration, collez, enregistrez, relancez Claude. Si le fichier a déjà des serveurs, ajoutez seulement « prospection ». Node.js requis.</p></div><button className="btn" onClick={() => copy(desktop(config.token))}><Copy />Copier la configuration</button></div>
      <div className="notice">La copie contient votre jeton secret : ne la partagez pas, elle permet de lancer des envois. {local ? "Cette adresse est locale : l’application doit tourner sur cet ordinateur. Claude sur le web ne peut pas l’atteindre." : "Les connecteurs de claude.ai demandent une connexion OAuth, que ce serveur ne propose pas encore."}</div>
    </>}
  </div>;
}
