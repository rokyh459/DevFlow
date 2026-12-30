import { useEffect, useState } from 'react'
import type { Piece } from '@devflow/core/sync/lines'
import { Diff } from '@devflow/kit/code/Diff'
import { fileSize } from '@devflow/kit/data/format'
import { Segmented } from '@devflow/ui'
import type { SourceChange } from '../../sources/check'
import type { ChangeView } from '../../sources/view'

/** What is different, by what kind of file it is. `onText`: the text put together, once every place is chosen. */
export function ChangeBody({ view, change, onText }: { view: ChangeView; change: SourceChange; onText: (text: string | null) => void }) {
  if (view.kind === 'text') return <Diff files={[view.file]} />
  if (view.kind === 'pieces') return <Pieces pieces={view.pieces} onText={onText} />
  const [before, after] = change.side === 'both' ? ['This computer', 'DevFlow'] : ['Before', 'After']
  return <div className="source-pictures"><Shown title={before} bytes={view.before} mime={view.mime} /><Shown title={after} bytes={view.after} mime={view.mime} /></div>
}

function Shown({ title, bytes, mime }: { title: string; bytes: Uint8Array | null; mime: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!bytes || !mime.startsWith('image/')) return
    const made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [bytes, mime])
  return <figure><figcaption>{title} <span>{bytes ? fileSize(bytes.length) : 'Not there'}</span></figcaption>{url && <img src={url} alt={`${title}: the picture`} />}</figure>
}

type Pick = 'mine' | 'theirs' | 'both'
const OPTIONS: { value: Pick; label: string }[] = [{ value: 'mine', label: 'This computer' }, { value: 'theirs', label: 'DevFlow' }, { value: 'both', label: 'Both' }]
/** Lines around a place to choose at. The rest of what is the same is only counted. */
const AROUND = 3

function Pieces({ pieces, onText }: { pieces: Piece[]; onText: (text: string | null) => void }) {
  const [picks, setPicks] = useState<Record<number, Pick>>({}), places = pieces.flatMap((p, i) => ('lines' in p ? [] : [i]))
  useEffect(() => {
    if (places.some(i => !picks[i])) return onText(null)
    onText(pieces.flatMap((p, i) => ('lines' in p ? p.lines : picks[i] === 'mine' ? p.mine : picks[i] === 'theirs' ? p.theirs : [...p.mine, ...p.theirs])).join('\n'))
  }, [picks])
  return (
    <div className="source-pieces">
      <p className="muted">{places.length === 1 ? 'Both changed the same place. Choose what stays.' : `Both changed the same ${places.length} places. Choose what stays in each.`}</p>
      {pieces.map((p, i) => ('lines' in p ? <Same key={i} lines={p.lines} start={!i} end={i === pieces.length - 1} /> : (
        <section key={i} className="source-place" aria-label={`Place ${places.indexOf(i) + 1} of ${places.length}`}>
          <Segmented size="s" label={`Place ${places.indexOf(i) + 1}: keep`} value={picks[i] ?? ('' as Pick)} options={OPTIONS} onChange={v => setPicks(old => ({ ...old, [i]: v }))} />
          <Side title="This computer" lines={p.mine} out={picks[i] === 'theirs'} /><Side title="DevFlow" lines={p.theirs} out={picks[i] === 'mine'} />
        </section>)))}
    </div>
  )
}
const Side = ({ title, lines, out }: { title: string; lines: string[]; out: boolean }) => (
  <div className="source-side" data-out={out || undefined}><span>{title}</span><pre>{lines.length ? lines.join('\n') || ' ' : <em>Nothing here</em>}</pre></div>
)
function Same({ lines, start, end }: { lines: string[]; start: boolean; end: boolean }) {
  const before = start ? 0 : AROUND, after = end ? 0 : AROUND, hidden = lines.length - before - after
  if (hidden <= 1) return <pre className="source-same">{lines.join('\n')}</pre>
  return <pre className="source-same">{lines.slice(0, before).join('\n')}{before > 0 && '\n'}<em>{hidden} lines are the same</em>{after > 0 && '\n'}{after > 0 && lines.slice(-after).join('\n')}</pre>
}
