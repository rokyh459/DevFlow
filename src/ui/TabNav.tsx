import React, { useLayoutEffect, useRef, useState } from 'react'

export type TabItem = { href: string; label: string; current: boolean; count?: number }

/** Links that switch the view under a page header. The underline slides to the open one. */
export function TabNav({ items, label }: { items: TabItem[]; label: string }) {
  const nav = useRef<HTMLElement>(null)
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null)
  const moved = useRef(false)
  const at = items.findIndex(i => i.current)
  useLayoutEffect(() => {
    const root = nav.current!
    const measure = () => {
      const a = root.querySelector<HTMLElement>('[aria-current="page"] .tab-label')
      setBar(a ? { x: a.offsetLeft + (a.parentElement as HTMLElement).offsetLeft, w: a.offsetWidth } : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [at, items.map(i => i.count).join()])
  useLayoutEffect(() => { if (bar) requestAnimationFrame(() => { moved.current = true }) }, [bar !== null])
  return (
    <nav ref={nav} className="tabs tab-nav" aria-label={label}>
      {items.map(i => (
        <a key={i.href} href={i.href} aria-current={i.current ? 'page' : undefined}>
          <span className="tab-label">{i.label}</span>
          {!!i.count && <span className="tab-count" aria-label={`, ${i.count}`}>{i.count > 99 ? '99+' : i.count}</span>}
        </a>
      ))}
      {bar && <span className="tab-bar" aria-hidden="true" data-moves={moved.current || undefined} style={{ transform: `translateX(${bar.x}px)`, width: bar.w }} />}
    </nav>
  )
}
