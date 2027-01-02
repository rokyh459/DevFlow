import React, { memo, useState } from 'react'
import { Crosshair } from 'lucide-react'
import { WEIGHT, type Place, type Problem, type Weight } from '@devflow/core/inspect/found'
import { plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Pill, type Tone } from '@devflow/ui'
import { show } from './checking'
import type { Kind } from './keep'
import { Make, Row } from './parts'
import { copyFound } from './save'
import { useWatch } from './watch'

const TONE: Record<Weight, Tone> = { 3: 'red', 2: 'amber', 1: undefined }
const PLACES = 20
/** `code` in a sentence. */
const Words = ({ text }: { text: string }) => <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>
const go = async (at: string[]) => { if (!await show(at)) useUi.getState().toast({ text: 'It isn’t on the page now' }) }

/** One thing that is wrong, however often. Opens to how to fix it and where it is. */
export const FoundRow = memo(function FoundRow({ found: f, area, ticked, onTick, onMake, page }: {
  found: Problem; /** Which group it is of. */ area?: string; ticked: boolean; onTick?: (id: string, on: boolean) => void; onMake: (kind: Kind, id: string) => void
  /** The page it is on, when that isn't the one in the tab: nothing can be shown there. */ page?: string
}) {
  const [open, setOpen] = useState(false), note = [area, f.places.length > 1 && plural(f.places.length, 'place')].filter(Boolean).join(' · ')
  return (
    <Row id={f.id} name={f.title} note={note} side={<Pill tone={TONE[f.weight]}>{WEIGHT[f.weight]}</Pill>} ticked={ticked} onTick={onTick} open={open} onOpen={() => setOpen(!open)}>
      <div className="ins-fix">
        <p><Words text={f.fix} /> {f.more && <a href={f.more} target="_blank" rel="noreferrer">Learn more</a>}</p>
        {f.places.length > 0 && <ul className="ins-places">
          {f.places.slice(0, PLACES).map((p, i) => <Where key={i} place={p} here={!page} />)}
          {f.places.length > PLACES && <li className="ins-more">and {f.places.length - PLACES} more</li>}
        </ul>}
        <Make run={kind => onMake(kind, f.id)} copy={() => copyFound([f], page ?? useWatch.getState().url)} />
      </div>
    </Row>
  )
})

const Where = ({ place: p, here }: { place: Place; here: boolean }) => (
  <li>
    <span>{p.note && <span>{p.note}</span>}{(p.html || !p.note) && <code>{p.html ?? p.at.join(' ')}</code>}</span>
    {here && p.at.length > 0 && <Button size="s" icon={<Crosshair size={14} />} onClick={() => void go(p.at)}>Show</Button>}
  </li>
)
