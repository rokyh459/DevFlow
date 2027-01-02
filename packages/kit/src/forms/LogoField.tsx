import { useRef, useState, type ReactNode } from 'react'
import { ImageUp, X } from 'lucide-react'
import { makeLogo } from '@devflow/core/media/logo'
import { cx } from '@devflow/ui'

/** A logo to choose or drop: the picture is the button, in a row before a field. '' is none. */
export function LogoField({ value, onChange, preview, id, ...aria }: {
  value: string; onChange: (v: string) => void; preview: ReactNode; id?: string; 'aria-describedby'?: string
}) {
  const input = useRef<HTMLInputElement>(null), choose = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false), [error, setError] = useState<string | null>(null)
  const take = async (file: File | undefined) => {
    if (!file) return
    try { onChange(await makeLogo(file, 'contain')); setError(null) } catch (e) { setError((e as Error).message) }
  }
  const remove = () => { onChange(''); setError(null); choose.current?.focus() }
  return (
    <div id={id} role="group" aria-label="Logo" {...aria} className={cx('logo-field', over && 'over')}
      onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]) }}>
      <input ref={input} type="file" accept="image/*" hidden tabIndex={-1} onChange={e => { void take(e.target.files?.[0]); e.target.value = '' }} />
      <span className="logo-tile">
        <button ref={choose} type="button" className="logo-pick" aria-label={value ? 'Change picture' : 'Choose picture'} onClick={() => input.current?.click()}>
          {preview}
          {!value && <span className="logo-badge" aria-hidden="true"><ImageUp size={11} /></span>}
        </button>
        {value && <button type="button" className="logo-remove" aria-label="Remove picture" onClick={remove}><X size={11} /></button>}
      </span>
      {error && <p className="notice red" role="alert">{error}</p>}
    </div>
  )
}
