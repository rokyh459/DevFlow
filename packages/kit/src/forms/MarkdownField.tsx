import { useEffect, useState } from 'react'
import { Button } from '@devflow/ui'
import { hasDraft } from '@devflow/ui/windows/store'
import { Markdown } from '@devflow/ui/Markdown'

/** Markdown that shows rendered, and turns into its text when clicked. */
export function MarkdownField({ value, onSave, label, placeholder }: { value: string; onSave: (v: string) => void; label: string; placeholder: string }) {
  const [editing, setEditing] = useState(() => hasDraft(label))
  const [draft, setDraft] = useState(value)
  useEffect(() => { if (!editing) setDraft(value) }, [value, editing])
  const save = () => { setEditing(false); if (draft !== value) onSave(draft) }
  return (
    <section className="section">
      <div className="section-head"><h2>{label}</h2>{!editing && value && <Button small variant="quiet" onClick={() => setEditing(true)}>Edit</Button>}</div>
      {editing ? (
        <textarea className="textarea md-edit" autoFocus aria-label={label} value={draft} placeholder={placeholder} rows={Math.min(18, Math.max(4, draft.split('\n').length + 1))}
          onChange={e => setDraft(e.target.value)} onBlur={save}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(value); setEditing(false) } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save() }} />
      ) : value ? <Markdown source={value} onDoubleClick={() => setEditing(true)} />
        : <button type="button" className="placeholder-btn" onClick={() => setEditing(true)}>{placeholder}</button>}
    </section>
  )
}
