import React, { useState } from 'react'
import { prefixes, type Bindings } from '../../core/shortcuts/bindings'
import { COMMAND, type Command } from '../../core/shortcuts/commands'
import { refusal, sayKeys, strokesOf } from '../../core/shortcuts/keys'
import { mac } from '../../app/shortcuts'
import { useMedia } from '../../app/hooks'
import { Segmented, Tooltip } from '../../ui'

/** Rows of keys, each as wide as it says in quarters of a key; the ones without a letter only hold the shape. */
const ROWS: [string, number][][] = [
  [...'`1234567890-='].map((k): [string, number] => [k, 4]).concat([['⌫', 8]]),
  [['⇥', 6], ...[...'QWERTYUIOP[]'].map((k): [string, number] => [k, 4]), ['\\', 6]],
  [['⇪', 7], ...[..."ASDFGHJKL;'"].map((k): [string, number] => [k, 4]), ['↵', 9]],
  [['⇧', 9], ...[...'ZXCVBNM,./'].map((k): [string, number] => [k, 4]), ['⇧ ', 11]],
]
/** What Shift types, on the keyboard that is drawn. */
const SHIFTED: Record<string, string> = Object.fromEntries([...'`1234567890-=[]\\;\',./'].map((k, i) => [k, '~!@#$%^&*()_+{}|:"<>?'[i]]))

type Use = 'free' | 'used' | 'page' | 'start' | 'kept'

/** Which keys are taken. A row of what can be held down or pressed first; pointing at a key says what it does. */
export function KeyboardPicture({ bindings, pick, picked }: { bindings: Bindings; pick: (keys: string) => void; picked: string | null }) {
  const wide = useMedia('(min-width: 48rem)')
  const starts = [...prefixes(bindings).keys()].slice(0, 5)
  const [asked, setLayer] = useState(''), layer = asked.endsWith('+') || starts.includes(asked.trim()) ? asked : ''
  if (!wide) return null
  const has = new Map<string, Command[]>()
  for (const [id, list] of bindings) for (const k of list) has.set(k, [...(has.get(k) ?? []), COMMAND.get(id)!])
  /** The key in this layer, on its own and with Shift. */
  const of = (k: string) => {
    const letter = /[A-Z]/.test(k), held = layer.endsWith('+')
    return [`${layer}${k}`, letter ? `${layer}Shift+${k}` : held ? `${layer}Shift+${k}` : `${layer}${SHIFTED[k]}`]
  }
  return (
    <figure className="kb" aria-label="Keys that are in use">
      <div className="kb-layers"><Segmented size="s" label="Keys" value={layer} onChange={setLayer} options={[
        { value: '', label: 'Alone' }, ...starts.map(s => ({ value: `${s} `, label: `After ${sayKeys(s, mac)}` })), { value: 'Mod+', label: mac ? '⌘' : 'Ctrl' }, { value: 'Alt+', label: mac ? '⌥' : 'Alt' },
      ]} /></div>
      <div className="kb-keys" aria-hidden="true">{ROWS.map((row, i) => <div key={i} className="kb-row">{row.map(([k, width]) => {
        const style = { '--w': width } as React.CSSProperties
        if (!(k in SHIFTED) && !/^[A-Z]$/.test(k)) return <span key={k} className="kb-key kb-blank" style={style}>{k.trim()}</span>
        const both = of(k), start = !layer && both.find(x => starts.includes(x))
        const uses = both.flatMap(keys => (has.get(keys) ?? []).map(c => ({ keys, c })))
        const kept = !uses.length && !!refusal(strokesOf(both[0]).at(-1)!)
        const use: Use = start ? 'start' : uses.some(u => u.c.scope === 'app') ? 'used' : uses.length ? 'page' : kept ? 'kept' : 'free'
        const lines = [...(start ? [`${sayKeys(start, mac)}, then another key`] : []), ...uses.map(u => `${sayKeys(u.keys, mac)}: ${u.c.label}${u.c.scope === 'app' ? '' : ` (${u.c.group.toLowerCase()})`}`)]
        return (
          <Tooltip key={k} delay={120} content={lines.length ? <span className="kb-tip">{lines.map(l => <span key={l}>{l}</span>)}</span> : `${sayKeys(both[0], mac)} ${kept ? 'is kept by the browser' : 'is free'}`}>
            <button type="button" tabIndex={-1} className="kb-key" style={style} data-use={use} data-on={(picked && both.includes(picked)) || undefined}
              onClick={() => (start ? setLayer(`${start} `) : pick(uses[0]?.keys ?? both[0]))}>{k}</button>
          </Tooltip>
        )
      })}</div>)}</div>
      <figcaption><span data-use="used">In use</span><span data-use="page">Only on some pages</span>{!layer && starts.length > 0 && <span data-use="start">Starts a list</span>}{layer === 'Mod+' && <span data-use="kept">Kept by the browser</span>}<span data-use="free">Free</span></figcaption>
    </figure>
  )
}
