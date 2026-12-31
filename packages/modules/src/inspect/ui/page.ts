import type { AxeRule } from '@devflow/core/inspect/access'
import type { PageFacts } from '@devflow/core/inspect/seo'

/*
 * These run in the inspected page: Chrome is given their text, so each holds all it needs and imports only types.
 */

/** What the page tells search engines. */
export function readFacts(): PageFacts {
  const cut = (text: string | null | undefined, to = 500) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, to)
  const all = <T extends Element>(what: string) => [...document.querySelectorAll<T>(what)].slice(0, 200)
  const meta = (name: string) => document.querySelector(`meta[name="${name}" i]`)?.getAttribute('content') ?? null
  const shares = (name: string) => !!document.querySelector(`meta[property="og:${name}" i], meta[name="og:${name}" i], meta[name="twitter:${name}" i]`)?.getAttribute('content')?.trim()
  const { devflowWay: way } = globalThis as unknown as { devflowWay: (el: Element) => string } // measure.ts
  const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[aria-hidden="true"]')
  return {
    url: location.href, title: cut(document.title), description: meta('description') === null ? null : cut(meta('description'), 1000),
    robots: cut(all('meta[name="robots" i], meta[name="googlebot" i]').map(m => m.getAttribute('content')).join(', ')), viewport: meta('viewport'),
    canonical: all('link[rel="canonical" i]').map(l => cut(l.getAttribute('href'), 2000)),
    headings: all('h1, h2, h3, h4, h5, h6').filter(seen).map(h => ({ level: Number(h.localName[1]), text: cut(h.textContent, 80), at: way(h) })),
    share: { title: shares('title'), description: shares('description'), image: shares('image') },
    languages: all('link[rel="alternate" i][hreflang]').map(l => ({ code: cut(l.getAttribute('hreflang'), 40), href: cut(l.getAttribute('href'), 2000) })),
    badData: all('script[type="application/ld+json" i]').flatMap(s => { try { JSON.parse(s.textContent ?? ''); return [] } catch (e) { return [cut((e as Error).message, 200)] } }),
  }
}

/** axe-core is in the page by now (axe.min.js), out of the page's own reach. */
export async function runAxe(tags: string[], most: number): Promise<AxeRule[]> {
  const { axe } = globalThis as unknown as { axe: { run: (what: Document, how: object) => Promise<{ violations: AxeRule[] }> } }
  const { violations } = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'], iframes: false })
  return violations.map(({ id, impact, help, helpUrl, nodes }) => ({
    id, impact, help, helpUrl,
    nodes: nodes.slice(0, most).map(n => ({ target: n.target, html: n.html.slice(0, 200), any: n.any.map(c => ({ id: c.id, data: c.id === 'color-contrast' ? c.data : null })) })),
  }))
}

/** Goes to a place and draws a line around it for a moment. false: it isn't there, or can't be seen now. */
export function showPlace(at: string[]): boolean {
  let el: Element | null = null, root: Document | ShadowRoot | null = document
  for (const step of at) {
    try { el = root?.querySelector(step) ?? null } catch { return false }
    if (!el) return false
    root = el.shadowRoot
  }
  if (!el || !el.checkVisibility()) return false
  const target = el, NAME = 'devflow-here', till = performance.now() + 3000
  document.querySelector(NAME)?.remove()
  target.scrollIntoView({ block: 'center', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  const box = document.createElement(NAME)
  box.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;border-radius:4px;outline:3px solid #e5484d;outline-offset:3px;box-shadow:0 0 0 6px #fff'
  document.documentElement.append(box)
  const follow = () => {
    if (!box.isConnected) return
    if (performance.now() > till || !target.isConnected) return box.remove()
    const r = target.getBoundingClientRect()
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    requestAnimationFrame(follow)
  }
  follow()
  return true
}
