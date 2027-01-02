import React, { useState } from 'react'
import { Crosshair, CornerLeftUp, SquareDashedMousePointer } from 'lucide-react'
import { contrastOf, cssOf, factsOf, pickedText, type Picked } from '@devflow/core/inspect/picked'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { Button, Checkbox, EmptyState, Pill } from '@devflow/ui'
import { keep, kindsNow, type Kind } from './keep'
import { Code, Head, Make } from './parts'
import { cancel, pick, pickParent, showPicked, usePick } from './picker'
import { pageOf } from './results'
import { hostOf, useWatch } from './watch'

/** Point at something on the page, and see what it is. */
export function Pick() {
  const url = useWatch(s => s.url), { page, picking, picked, shot } = usePick()
  if (picking) return <EmptyState art="link" title="Click something on the page" actions={<Button onClick={() => void cancel()}>Cancel</Button>} />
  const start = (size?: 's') => <Button size={size} variant="primary" icon={<SquareDashedMousePointer size={14} />} onClick={() => void pick()}>Pick</Button>
  if (!picked || page !== pageOf(url)) return <EmptyState art="link" title="Pick something on the page" actions={start()}>Its size, spacing, font and colours</EmptyState>
  return <Shown key={picked.at.join(' ')} picked={picked} shot={shot} url={url} start={start('s')} />
}

const Color = ({ value }: { value: string }) => <><i className="ins-swatch" style={{ background: value }} aria-hidden="true" />{value}</>

function Shown({ picked: p, shot, url, start }: { picked: Picked; shot: string | null; url: string; start: React.ReactNode }) {
  const [withShot, setWithShot] = useState(true), c = contrastOf(p), css = cssOf(p)
  const make = (kind: Kind) => void keep(kind, kind === 'snippet'
    ? { title: `${p.label} of ${hostOf(url)}`, text: css, url }
    : { title: `Change ${p.name ? `“${p.name.slice(0, 60)}”` : p.label}`, text: pickedText(p, url), url, shot: kind === 'task' && withShot ? shot : null })
  return (
    <div className="ins">
      <Head title={p.label}>{start}</Head>
      <div className="ins-do">
        <Button size="s" icon={<Crosshair size={14} />} onClick={() => void showPicked()}>Show</Button>
        <Button size="s" icon={<CornerLeftUp size={14} />} onClick={() => void pickParent()}>Pick its parent</Button>
      </div>
      {shot ? <figure className="ins-shot">
        <img src={shot} alt={`${p.label} on the page`} />
        {kindsNow(['task']).length > 0 && <Checkbox checked={withShot} label="Add the picture to the task" onChange={setWithShot} />}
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
      <Make kinds={['task', 'note', 'snippet']} run={make} copy={() => void copyText(pickedText(p, url), 'Copied')} />
      <Code text={css} what="the CSS" />
    </div>
  )
}
