"use client";
import { useId, useState } from "react";
import { Info as InfoIcon } from "lucide-react";

// Libellé de champ suivi d'un « i » : l'explication s'ouvre au clic et se referme au clic suivant.
export default function Label({ text, help, htmlFor }: { text: string; help: string; htmlFor?: string }) {
  const [open, setOpen] = useState(false), id = useId();
  return <>
    <div className="labelrow">
      <label htmlFor={htmlFor}>{text}</label>
      <button type="button" className="info" aria-label={`Explication : ${text}`} aria-expanded={open} aria-controls={id} title={help} onClick={() => setOpen(!open)}><InfoIcon /></button>
    </div>
    {open && <p id={id} className="help">{help}</p>}
  </>;
}
