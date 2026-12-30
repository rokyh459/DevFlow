import { useRef, useState, type ReactNode } from 'react'
import { ImageUp, X } from 'lucide-react'
import { makeLogo } from '@devflow/core/media/logo'
import { Button, cx } from '@devflow/ui'

/** A logo to choose or drop, beside how it will look. '' is none. */
export function LogoField({ value, onChange, preview, id, ...aria }: { value: string; onChange: (v: string) => void; preview: ReactNode; id?: string; 'aria-describedby'?: string }) {
  const input = useRef<HTMLInputElement>(null), choose = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false), [error, setError] = useState<string | null>(null)
  const take = async (file: File | undefined) => {
    if (!file) return
    try { onChange(await makeLogo(file, 'contain')); setError(null) } catch (e) { setError((e as Error).message) }
  }
  return (
    <div id={id} role="group" aria-label="Logo" {...aria} className={cx('logo-field', over && 'over')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]) }}>
      {preview}
      <input ref={input} type="file" accept="image/*" hidden tabIndex={-1} onChange={e => { void take(e.target.files?.[0]); e.target.value = '' }} />
      <Button ref={choose} size="s" icon={<ImageUp size={13} />} onClick={() => input.current?.click()}>{value ? 'Change picture' : 'Choose picture'}</Button>
      {value && <Button size="s" variant="ghost" icon={<X size={13} />} onClick={() => { onChange(''); setError(null); choose.current?.focus() }}>Remove</Button>}
      {error && <p className="notice red" role="alert">{error}</p>}
    </div>
  )
}
