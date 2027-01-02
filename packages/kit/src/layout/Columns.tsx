import { Tooltip } from '@devflow/ui'

export interface Column { key: string; name: string; mark: string; /** 0 to 1; null for none. */ at: number | null; tip: string }
/** One value for each piece of time: columns from the bottom, or dots for what has no zero. */
export function Columns({ label, items, ticks, short, dots, bare,
  every }: { label: string; items: Column[]; ticks: { at: number; label: string }[]; short?: boolean; dots?: boolean; /** The panel under it has the dates. */ bare?: boolean; every?: boolean }) {
  const step = every ? 1 : Math.ceil(items.length / 6)
  return <>
    <div className="cols" data-short={short || undefined} data-bare={bare || undefined} aria-hidden="true">
      {ticks.map(t => <div key={t.label} className="flow-line" style={{ bottom: `${t.at * 100}%` }}><span>{t.label}</span></div>)}
      {items.map((c, i) => (
        <Tooltip key={c.key} delay={0} labelOnly content={<span className="flow-tip"><span>{c.name}</span><b>{c.tip}</b></span>}>
          <div className="cols-band">
            {c.at !== null && (dots ? <i style={{ bottom: `${c.at * 100}%` }} /> : <span style={{ height: `max(2px, ${c.at * 100}%)` }} />)}
            {!bare && (items.length - 1 - i) % step === 0 && <time>{c.mark}</time>}
          </div>
        </Tooltip>))}
    </div>
    <div className="visually-hidden"><table><caption>{label}</caption><thead><tr><th>When</th><th>{label}</th></tr></thead><tbody>{items.filter(c => c.at !== null).map(c => <tr key={c.key}>
      <th>{c.name}</th><td>{c.tip}</td></tr>)}</tbody></table></div>
  </>
}
