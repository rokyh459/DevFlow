import type { Link } from '@devflow/core/inspect/links'
import type { SafetyFacts } from '@devflow/core/inspect/safety'
import type { SpeedFacts } from '@devflow/core/inspect/speed'

/*
 * These run in the inspected page, as those in page.ts: each holds all it needs. `shareWay` goes first, for the others.
 */
interface Shared { devflowWay: (el: Element) => string }

/** The way to an element: from the nearest one with an ID of its own. */
export function shareWay() {
  (globalThis as unknown as Shared).devflowWay = el => {
    const steps: string[] = []
    for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.id && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) { steps.unshift(`#${CSS.escape(e.id)}`); break }
      const tag = e.localName, like = [...e.parentElement?.children ?? []].filter(x => x.localName === tag)
      steps.unshift(like.length > 1 ? `${tag}:nth-of-type(${like.indexOf(e) + 1})` : tag)
    }
    return steps.join(' > ')
  }
}

/** What the browser wrote down while the page loaded. */
export async function readSpeed(): Promise<SpeedFacts> {
  type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node: Node | null }[] }
  type Largest = PerformanceEntry & { element: Element | null }
  const { devflowWay: way } = globalThis as unknown as Shared
  const at = (n: Node | null | undefined) => { const el = n instanceof Element ? n : n?.parentElement; return el?.isConnected && el.getRootNode() === document ? way(el) : null }
  const kept = (type: string) => new Promise<PerformanceEntry[]>(ok => {
    const seen = new PerformanceObserver(list => { seen.disconnect(); ok(list.getEntries()) })
    seen.observe({ type, buffered: true })
    // None is never told of.
    setTimeout(() => { seen.disconnect(); ok([]) }, 300)
  })
  const [largest, shifts] = await Promise.all([kept('largest-contentful-paint') as Promise<Largest[]>, kept('layout-shift') as Promise<Shift[]>])
  const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[], last = largest.at(-1)
  const first = performance.getEntriesByName('first-contentful-paint')[0]?.startTime
  // A page that changed its address by itself was loaded as another one, and a tab out of view paints when it is looked at.
  const same = !!nav && new URL(nav.name).pathname === location.pathname
  const hidden = first !== undefined && performance.getEntriesByType('visibility-state').some(e => e.name === 'hidden' && e.startTime < first)
  const whole = (n: number) => Math.round(n), picture = /\.(avif|gif|jpe?g|png|svg|webp)$/i
  return {
    paint: same && !hidden && first !== undefined ? { first: whole(first), largest: last ? whole(last.startTime) : null, largestAt: at(last?.element) } : null,
    jumps: shifts.filter(s => !s.hadRecentInput).map(s => ({ value: s.value, at: s.startTime, places: (s.sources ?? []).map(x => at(x.node)).filter(x => x !== null) })),
    server: same && nav.responseStart > 0 ? whole(nav.responseStart - nav.requestStart) : null,
    files: (performance.getEntriesByType('resource') as (PerformanceResourceTiming & { renderBlockingStatus?: string })[])
      .filter(e => /^https?:/.test(e.name) && !['fetch', 'xmlhttprequest', 'beacon'].includes(e.initiatorType)).slice(0, 1000)
      .map(e => ({
        url: e.name, kind: e.initiatorType === 'img' || picture.test(new URL(e.name).pathname) ? 'picture' : e.initiatorType,
        ms: whole(e.duration), size: e.encodedBodySize || null, blocks: e.renderBlockingStatus === 'blocking',
      })),
    pictures: [...document.images].filter(i => i.naturalWidth && i.getBoundingClientRect().width && !/\.svg([?#]|$)/i.test(i.currentSrc)).slice(0, 300)
      .map(i => ({ url: i.currentSrc, at: way(i), shown: i.getBoundingClientRect().width, own: i.naturalWidth })),
    dense: devicePixelRatio,
  }
}

/** How it is protected. Of a cookie only its name leaves the page. */
export function readSafety(): SafetyFacts {
  const { devflowWay: way } = globalThis as unknown as Shared
  const from = (what: string, name: string) => [...document.querySelectorAll(what)].map(el => ({ url: el.getAttribute(name)?.trim() ?? '', at: way(el) }))
  return {
    url: location.href, secure: isSecureContext,
    plain: [...from('img, script, iframe, audio, video, source, embed', 'src'), ...from('link[rel~="stylesheet" i], link[rel~="icon" i]', 'href'), ...from('form', 'action')]
      .filter(x => /^http:/i.test(x.url)).slice(0, 100),
    cookies: document.cookie.split(';').map(c => c.split('=')[0].trim()).filter(Boolean).slice(0, 200),
    policy: !!document.querySelector('meta[http-equiv="content-security-policy" i]'),
  }
}

export function readLinks(): Link[] {
  const { devflowWay: way } = globalThis as unknown as Shared
  return [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].slice(0, 3000).filter(a => /^https?:/.test(a.href)).map(a => ({ url: a.href, at: way(a) }))
}
