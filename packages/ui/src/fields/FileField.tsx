import { useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'
import { cx, useStableId } from '../core'

/** Pick files by clicking or dropping. The picked files are listed with a remove button each. */
export function FileField({ files, onChange, accept, multiple, disabled, hint = 'or drop files here', id: givenId, ...aria }: {
  files: File[]; onChange: (files: File[]) => void; accept?: string; multiple?: boolean; disabled?: boolean; hint?: string; id?: string
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = (list: FileList | null) => {
    if (!list?.length) return
    const picked = [...list].filter(f => !accept || accept.split(',').some(a => {
      const t = a.trim()
      return t.startsWith('.') ? f.name.toLowerCase().endsWith(t.toLowerCase()) : t.endsWith('/*') ? f.type.startsWith(t.slice(0, -1)) : f.type === t
    }))
    onChange(multiple ? [...files, ...picked] : picked.slice(0, 1))
  }
  const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
  return (
    <div className="file-field">
      <div className={cx('dropzone', over && 'over', disabled && 'disabled')}
        onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); if (!disabled) add(e.dataTransfer.files) }}>
        <Upload size={18} aria-hidden="true" />
        <span>
          <button type="button" className="link-btn" disabled={disabled} id={id} aria-describedby={aria['aria-describedby']}
            onClick={() => input.current?.click()}>Choose {multiple ? 'files' : 'a file'}</button>
          <span className="muted"> {hint}</span>
        </span>
        <input ref={input} type="file" accept={accept} multiple={multiple} hidden tabIndex={-1}
          onChange={e => { add(e.target.files); e.target.value = '' }} />
      </div>
      {files.length > 0 && (
        <ul className="file-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="file-name">{f.name}</span><span className="muted">{kb(f.size)}</span>
              <button type="button" className="control-btn" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
