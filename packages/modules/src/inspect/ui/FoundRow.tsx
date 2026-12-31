import React, { memo, useState } from 'react'
import { Crosshair } from 'lucide-react'
import { AREA, WEIGHT, type Found, type Place, type Weight } from '@devflow/core/inspect/found'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Fold, Pill, type Tone } from '@devflow/ui'
import { show } from './checking'
import { Line } from './GroupRow'

const TONE: Record<Weight, Tone> = { 3: 'red', 2: 'amber', 1: undefined }
const PLACES = 20
/** `code` in a sentence. */
const Words = ({ text }: { text: string }) => <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>
const go = async (at: string[]) => { if (!await show(at)) useUi.getState().toast({ text: 'It isn’t on the page now' }) }

/** One thing that is wrong, however often. Opens to how to fix it and where it is. */
export const FoundRow = memo(function FoundRow({ found: f, area, ticked, onTick }: {
  found: Found; /** Says which group it is of. */ area: boolean; ticked: boolean; onTick?: (id: string, on: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <li className="ins-row" data-ticked={ticked || undefined}>
      <div className="ins-line">
        {onTick && <Checkbox checked={ticked} aria-label={`Select ${f.title}`} onChange={on => onTick(f.id, on)} />}
        <Line open={open} onOpen={() => setOpen(!open)}>
          <span className="ins-name">{f.title}</span>{area && <span className="ins-note">{AREA[f.area]}</span>}<Pill tone={TONE[f.weight]}>{WEIGHT[f.weight]}</Pill>
        </Line>
        {f.places.length > 1 && <span className="ins-sum"><strong>{f.places.length}</strong></span>}
      </div>
      <Fold open={open}>
        <div className="ins-fix">
          <p><Words text={f.fix} /> {f.more && <a href={f.more} target="_blank" rel="noreferrer">Learn more</a>}</p>
          {f.places.length > 0 && <ul className="ins-places">
            {f.places.slice(0, PLACES).map((p, i) => <Where key={i} place={p} />)}
            {f.places.length > PLACES && <li className="ins-more">and {f.places.length - PLACES} more</li>}
          </ul>}
        </div>
      </Fold>
    </li>
  )
})

const Where = ({ place: p }: { place: Place }) => (
  <li>
    <span>{p.note && <span>{p.note}</span>}{(p.html || !p.note) && <code>{p.html ?? p.at.join(' ')}</code>}</span>
    {p.at.length > 0 && <Button size="s" icon={<Crosshair size={14} />} onClick={() => void go(p.at)}>Show</Button>}
  </li>
)
