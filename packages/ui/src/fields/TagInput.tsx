import { useState } from 'react'
import { X } from 'lucide-react'
import { useStableId } from '../core'

/** A list of short words (tags, labels). Enter or comma adds, Backspace on empty removes the last. */
export function TagInput({ value, onChange, placeholder = 'Add…', suggestions = [], id: givenId, max, ...aria }: {
  value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[]; id?: string; max?: number
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const [text, setText] = useState('')
  const add = (raw: string) => {
    const tag = raw.trim().replace(/,$/, '')
    if (!tag || value.includes(tag) || (max && value.length >= max)) return setText('')
    onChange([...value, tag])
    setText('')
  }
  return (
    <div className="control tags" onPointerDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); document.getElementById(id)?.focus() } }}>
      <ul className="tag-list" aria-label="Added">
        {value.map(t => (
          <li key={t} className="tag">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter(x => x !== t))}><X size={11} /></button>
          </li>
        ))}
      </ul>
      <input id={id} className="control-input" value={text} placeholder={value.length ? '' : placeholder} list={suggestions.length ? `${id}-s` : undefined}
        aria-describedby={aria['aria-describedby']}
        onChange={e => (e.target.value.endsWith(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); add(text) }
          else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
        }}
        onBlur={() => add(text)} />
      {suggestions.length > 0 && <datalist id={`${id}-s`}>{suggestions.filter(s => !value.includes(s)).map(s => <option key={s} value={s} />)}</datalist>}
    </div>
  )
}
