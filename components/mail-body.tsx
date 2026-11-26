"use client";
import { useEffect, useRef, useState } from "react";

// Politique appliquée au contenu reçu : aucun script, aucune requête hormis images et polices.
const CSP = "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https: data:";
const frameDocument = (html: string) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#202124;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style></head><body>${html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, "")}<style>html,body{height:auto!important;min-height:0!important}html{overflow-y:hidden!important}body{display:flow-root!important}</style></body></html>`;

function HtmlBody({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null), observer = useRef<ResizeObserver | null>(null);
  const [height, setHeight] = useState(200);
  useEffect(() => () => observer.current?.disconnect(), []);
  // « allow-same-origin » sans « allow-scripts » : le parent peut mesurer la hauteur, le mail ne peut rien exécuter.
  const ready = () => {
    const page = frame.current?.contentDocument;
    if (!page?.body) return;
    page.querySelectorAll("a[href]").forEach(a => { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); });
    // On mesure le contenu et non la fenêtre du cadre, sinon la hauteur s'alimente elle-même.
    const measure = () => setHeight(Math.ceil(page.body.getBoundingClientRect().height) + (page.documentElement.scrollWidth > page.documentElement.clientWidth ? 20 : 2));
    observer.current?.disconnect();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(page.body);
    measure();
  };
  return <iframe ref={frame} className="mailframe" title={title} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={frameDocument(html)} onLoad={ready} style={{ height }} />;
}

export default function MailBody({ html, text, title }: { html: string; text: string; title: string }) {
  if (html) return <HtmlBody html={html} title={title} />;
  return <div className="mailtext">{text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).map((part, i) => i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part)}</div>;
}
