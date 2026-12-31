import React, { useState } from 'react'
import { Copy, Crosshair, CornerLeftUp, SquareDashedMousePointer } from 'lucide-react'
import { contrastOf, cssOf, factsOf, pickedText, type Picked } from '@devflow/core/inspect/picked'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, EmptyState, IconButton, Pill } from '@devflow/ui'
import { keep, kindsNow } from './keep'
import { cancel, pick, pickParent, showPicked, usePick } from './picker'
import { pageOf } from './results'
import { hostOf, useWatch } from './watch'

/** Point at something on the page, and see what it is. */
export function Pick() {
  const url = useWatch(s => s.url), { page, picking, picked, shot } = usePick()
  if (picking) return <EmptyState art="link" title="Click something on the page" actions={<Button onClick={() => void cancel()}>Cancel</Button>} />
  const start = <Button variant="primary" icon={<SquareDashedMousePointer size={14} />} onClick={() => void pick()}>Pick</Button>
  if (!picked || page !== pageOf(url)) return <EmptyState art="link" title="Pick something on the page" actions={start}>Its size, spacing, font and colours</EmptyState>
  return <Shown key={picked.at.join(' ')} picked={picked} shot={shot} url={url} start={start} />
}

const Color = ({ value }: { value: string }) => <><i className="ins-swatch" style={{ background: value }} aria-hidden="true" />{value}</>
const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'CSS copied' }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))

function Shown({ picked: p, shot, url, start }: { picked: Picked; shot: string | null; url: string; start: React.ReactNode }) {
  const [withShot, setWithShot] = useState(true), c = contrastOf(p), css = cssOf(p)
  const kinds = kindsNow(['task', 'note', 'snippet'])
  const make = (kind: (typeof kinds)[number]['id']) => void keep(kind, kind === 'snippet'
    ? { title: `${p.label} of ${hostOf(url)}`, text: css, url }
    : { title: `Change ${p.name ? `“${p.name.slice(0, 60)}”` : p.label}`, text: pickedText(p, url), url, shot: kind === 'task' && withShot ? shot : null })
  return (
    <div className="ins">
      <div className="ins-result">
        <div><strong className="ins-address">{p.label}</strong></div>{start}
      </div>
      <div className="ins-links">
        <Button size="s" icon={<Crosshair size={14} />} onClick={() => void showPicked()}>Show</Button>
        <Button size="s" icon={<CornerLeftUp size={14} />} onClick={() => void pickParent()}>What it is in</Button>
      </div>
      {shot ? <figure className="ins-shot">
        <img src={shot} alt={`${p.label} on the page`} />
        {kinds.some(k => k.id === 'task') && <Checkbox checked={withShot} label="Add the picture to the task" onChange={setWithShot} />}
      </figure>
        : <p className="ins-more">No picture. Click the DevFlow icon on that page once, then pick again.</p>}
      <dl className="ins-picked">
        {factsOf(p).map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
        {p.hasText && <div><dt>Text</dt><dd><Color value={p.color} /></dd></div>}
        <div><dt>Background</dt><dd>{p.background ? <Color value={p.background} /> : 'A picture or gradient'}</dd></div>
        {c && <div><dt>Contrast</dt><dd>
          {c.ratio} <Pill tone={c.better ? 'amber' : 'green'}>{c.better ? `Needs ${c.need}` : 'Good'}</Pill>{c.better && <span>Use <Color value={c.better} /></span>}
        </dd></div>}
        {(p.name || p.named) && <div><dt>Screen readers</dt><dd>{p.name ? `${p.name}${p.role ? `, ${p.role}` : ''}` : <Pill tone="red">No name</Pill>}</dd></div>}
      </dl>
      <div className="ins-links">{kinds.map(k => <Button key={k.id} icon={k.icon} onClick={() => make(k.id)}>{k.label}</Button>)}</div>
      <section className="ins-css" aria-label="CSS">
        <pre className="ins-body" tabIndex={0}>{css}</pre><IconButton small label="Copy the CSS" onClick={() => void copy(css)}><Copy size={14} /></IconButton>
      </section>
    </div>
  )
}
