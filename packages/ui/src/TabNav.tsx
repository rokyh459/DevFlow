import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Menu } from './Menu'
import { useTabDrag } from './tabDrag'

export type TabItem = { href: string; label: string; current: boolean; count?: number }

/**
 * Links that switch the view under a page header. The underline slides to the open one. `fold`: those that don't fit go
 * in a More menu, never the open one; otherwise the row slides sideways. `waiting`: its counts aren't here yet, see ui.css.
 * `onMove`: they can be dragged into another order. It gets a label, and the one it is put after (null: it is first now).
 */
export function TabNav({ items: given, label, fold, waiting, onMove }: {
  items: TabItem[]; label: string; fold?: boolean; waiting?: boolean; onMove?: (label: string, after: string | null) => void
}) {
  const nav = useRef<HTMLElement>(null)
  const { shown, held, on } = useTabDrag(nav, given.map(i => i.label), onMove)
  const items = shown.map(name => given.find(i => i.label === name)!)
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null)
  const [away, setAway] = useState<ReadonlySet<string>>(new Set())  // labels of the tabs in the menu
  const moved = useRef(false)
  const at = items.findIndex(i => i.current)
  useLayoutEffect(() => {
    const root = nav.current!
    const measure = () => {
      if (fold) {
        // Those in the menu are still there, unseen, so every width is known.
        const links = [...root.querySelectorAll<HTMLElement>('a[data-tab]')], widths = links.map(a => a.offsetWidth)
        const gap = parseFloat(getComputedStyle(root).columnGap) || 0, room = root.clientWidth
        const next = new Set<string>()
        if (room && widths.reduce((a, w) => a + w + gap, -gap) > room) {
          let left = room - (root.querySelector<HTMLElement>('.tab-more')?.offsetWidth ?? 0) - (at >= 0 ? widths[at] + gap : 0)
          let full = false
          items.forEach((t, i) => { if (i === at) return; if (!full && widths[i] + gap <= left) left -= widths[i] + gap; else { full = true; next.add(t.label) } })
        }
        setAway(was => (was.size === next.size && [...next].every(x => was.has(x)) ? was : next))
      }
      const a = root.querySelector<HTMLElement>('[aria-current="page"] .tab-label')
      setBar(a ? { x: a.offsetLeft + (a.parentElement as HTMLElement).offsetLeft, w: a.offsetWidth } : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [at, fold, away, items.map(i => `${i.label}${i.count ?? ''}`).join()])
  useLayoutEffect(() => { if (bar) requestAnimationFrame(() => { moved.current = true }) }, [bar !== null])
  const more = items.filter(i => away.has(i.label))
  return (
    <nav ref={nav} className="tabs tab-nav" aria-label={label} data-fold={fold || undefined} data-wait={waiting || undefined} {...on}>
      {items.map(i => (
        <a key={i.label} href={i.href} data-tab={i.label} data-away={away.has(i.label) || undefined} data-lifted={held === i.label || undefined}
          aria-keyshortcuts={onMove && 'Shift+ArrowLeft Shift+ArrowRight'}
          aria-current={i.current ? 'page' : undefined}>
          <span className="tab-label">{i.label}</span>
          {!!i.count && <span className="tab-count" aria-label={`, ${i.count}`}>{i.count > 99 ? '99+' : i.count}</span>}
        </a>
      ))}
      {fold && <span className="tab-more" data-away={!more.length || undefined}>
        <Menu label="More" placement="bottom-end" onPick={(to: string) => { location.hash = to }}
          items={more.map(i => ({ value: i.href, label: i.label, hint: i.count ? (i.count > 99 ? '99+' : String(i.count)) : undefined }))}
          trigger={p => <button type="button" {...p}>More<ChevronDown size={14} aria-hidden="true" /></button>} />
      </span>}
      {bar && <span className="tab-bar" aria-hidden="true" data-moves={moved.current || undefined} style={{ transform: `translateX(${bar.x}px)`, width: bar.w }} />}
    </nav>
  )
}
