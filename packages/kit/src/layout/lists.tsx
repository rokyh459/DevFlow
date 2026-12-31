import React, { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ButtonLink, Card, CardHeader, Paged } from '@devflow/ui'

const ROWS = 10
/** A list on Home, in the same card as the charts: the title inside, the rows lined up with it. A long one has pages. */
export function ListCard({ title, count, noun = ['item', 'items'], all, actions, children }: {
  title: string; count?: number; noun?: readonly [string, string]; all?: { label: string; href: string }
  /** Buttons at the end of its title. */
  actions?: ReactNode; children: ReactNode
}) {
  const rows = Children.toArray(children)
  return (
    <Card className="home-list">
      <CardHeader title={<>{title}{count !== undefined && <span className="home-count">{count}</span>}</>}
        actions={actions ?? (all && <ButtonLink size="s" variant="quiet" href={all.href}>{all.label}</ButtonLink>)} />
      {rows.length > ROWS ? <Paged items={rows} size={ROWS} noun={noun} label={`Pages of ${title}`}>{page => <div className="rows">{page}</div>}</Paged> : <div className="rows">{children}</div>}
    </Card>
  )
}

const FEW = 5
/** How many lines a feed asks for: it shows as many as there is room for. */
export const FEED = 20
/**
 * What happened, at the end of a column: as many lines as the column has room for, so it ends where the one beside it does.
 * On one column, a few.
 */
export function FeedCard({ title, all, children }: { title: string; all?: { label: string; href: string }; children: ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null), [fits, setFits] = useState(FEW)
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const row = el.firstElementChild
      if (!row) return
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0
      setFits(Math.max(FEW, Math.floor((el.clientHeight + gap + 1) / (parseFloat(getComputedStyle(row).minHeight) + gap))))
    }
    const sizes = new ResizeObserver(measure)
    measure(); sizes.observe(el)
    return () => sizes.disconnect()
  }, [])
  return (
    <Card className="home-list home-feed" style={{ '--least': Math.min(FEW, children.length), '--most': children.length } as React.CSSProperties}>
      <CardHeader title={title} actions={all && <ButtonLink size="s" variant="quiet" href={all.href}>{all.label}</ButtonLink>} />
      <div ref={ref} className="rows">{children.slice(0, fits)}</div>
    </Card>
  )
}

/** One thing in such a list: a sign, what it is with a line under it, and one fact on the right. */
export function ListItem({ sign, tone, color, title, sub, end, label, to, onOpen }: {
  sign: ReactNode; tone?: 'red' | 'amber' | 'accent'; color?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; label?: string; to?: string; onOpen?: () => void
}) {
  return (
    <div className="row home-item">
      {to ? <a className="row-open" href={to} aria-label={label} /> : onOpen && <button type="button" className="row-open" aria-label={label} onClick={onOpen} />}
      <span className="key-icon home-sign" data-tone={tone} style={color ? { '--sign': color } as React.CSSProperties : undefined} aria-hidden="true">{sign}</span>
      <div className="home-what"><span>{title}</span>{sub && <span>{sub}</span>}</div>
      {end && <div className="home-end">{end}</div>}
    </div>
  )
}
