import { TEMPLATES, type Template } from "@/lib/templates";

export default function TemplatePicker({ chosen, onChange, onEdit }: { chosen: number[]; onChange: (chosen: number[]) => void; onEdit: (template: Template) => void }) {
  return <>
    <div className="actions">
      <button type="button" className="btn" onClick={() => onChange(TEMPLATES.map((_, i) => i))}>Les 10 variantes</button>
      <button type="button" className="btn" disabled={!chosen.length} onClick={() => onChange([])}>Aucune</button>
    </div>
    <div className="templates">{TEMPLATES.map((t, i) => <div className="template" key={t.label}>
      <input type="checkbox" aria-label={`Inclure la variante ${t.label}`} checked={chosen.includes(i)} onChange={e => onChange(e.target.checked ? [...chosen, i].sort((a, b) => a - b) : chosen.filter(x => x !== i))} />
      <details>
        <summary><strong>{t.label}</strong> <span className="muted">{t.subject}</span></summary>
        <pre>{t.body}</pre>
        <button type="button" className="btn" onClick={() => onEdit(t)}>Modifier ce texte (message unique)</button>
      </details>
    </div>)}</div>
  </>;
}
