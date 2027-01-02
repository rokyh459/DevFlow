import { useEffect, useState } from 'react'
import { Dices, RefreshCw } from 'lucide-react'
import { generate, LETTERS, RECIPE, WORDS, type Recipe } from '@devflow/core/secrets/generate'
import { getLocal, setLocal } from '@devflow/core/session'
import { Button, Checkbox, IconButton, Popover, Segmented, Slider } from '@devflow/ui'

const LAST = 'devflow_passwords_recipe'

/** Beside a password's field: makes one, and puts it in. */
export function Generator({ onUse }: { onUse: (password: string) => void }) {
  return <Popover label="New password" trigger={p => <button type="button" className="control-btn" aria-label="Make a password" {...p}><Dices size={15} /></button>}>
    {close => <Make onUse={v => { onUse(v); close() }} />}</Popover>
}
function Make({ onUse }: { onUse: (password: string) => void }) {
  const [r, setR] = useState<Recipe | null>(null), [made, setMade] = useState(''), [again, setAgain] = useState(0)
  useEffect(() => { void getLocal<Partial<Recipe>>(LAST, {}).then(kept => setR({ ...RECIPE, ...kept })) }, [])
  useEffect(() => { if (r) void generate(r).then(setMade) }, [r, again])
  if (!r) return null
  const set = (p: Partial<Recipe>) => { const next = { ...r, ...p }; setR(next); void setLocal(LAST, next) }, words = r.kind === 'words', { least, most } = words ? WORDS : LETTERS
  return (
    <div className="pw-make">
      <div className="pw-made"><output data-secret className="pw-mono" aria-label="New password">{made}</output>
        <IconButton small label="Another one" onClick={() => setAgain(again + 1)}><RefreshCw size={14} /></IconButton></div>
      <Segmented size="s" label="Made of" value={r.kind} onChange={kind => set({ kind })} options={[{ value: 'letters', label: 'Characters' }, { value: 'words', label: 'Words' }]} />
      <div className="pw-length" aria-hidden="true"><span>{words ? 'Words' : 'Length'}</span><span className="num">{words ? r.words : r.length}</span></div>
      <Slider label={words ? 'Words' : 'Length'} min={least} max={words ? most : 64} value={words ? r.words : r.length} onChange={n => set(words ? { words: n } : { length: n })} />
      <Checkbox checked={r.capitals} onChange={capitals => set({ capitals })} label="Capitals" />
      <Checkbox checked={r.digits} onChange={digits => set({ digits })} label="Numbers" />
      {!words && <Checkbox checked={r.symbols} onChange={symbols => set({ symbols })} label="Symbols" />}
      {!words && <Checkbox checked={r.clear} onChange={clear => set({ clear })} label="No look-alikes" />}
      <Button variant="primary" onClick={() => onUse(made)}>Use it</Button>
    </div>
  )
}
