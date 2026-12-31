import type { Picked } from '@devflow/core/inspect/picked'

/*
 * These run in the inspected page, as those in page.ts: each holds all it needs. `measure.ts` has `shareWay`, which goes first.
 */
interface Shared { devflowWay: (el: Element) => string; devflowPicked?: Element; devflowStop?: () => void }

/** Follows the pointer until something is clicked, which the page doesn't hear of. false: it was stopped. */
export function pickOne(): Promise<boolean> {
  const mine = globalThis as unknown as Shared
  mine.devflowStop?.()
  return new Promise(done => {
    const host = document.createElement('devflow-pick'), root = host.attachShadow({ mode: 'closed' }), away = new AbortController()
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
    root.innerHTML = `<style>
      div{position:fixed;box-sizing:border-box;border:2px solid #3b82f6;background:#3b82f626;border-radius:2px}
      span{position:fixed;padding:2px 8px;border-radius:6px;background:#15181c;color:#f4f5f6;font:500 12px/20px system-ui,sans-serif;white-space:nowrap}
    </style><div hidden></div><span hidden></span>`
    const box = root.querySelector('div')!, tip = root.querySelector('span')!
    let over: Element | null = null
    const end = (picked: boolean) => {
      away.abort(); clearInterval(beat); host.remove(); mine.devflowStop = undefined
      if (picked && over) mine.devflowPicked = over
      done(picked && !!over)
    }
    mine.devflowStop = () => end(false)
    // The panel may be closed meanwhile.
    const beat = setInterval(() => { void chrome.runtime.sendMessage({ type: 'devflow:inspect', what: 'picking' }).catch(() => null).then(on => { if (on !== true) end(false) }) }, 1000)
    const draw = () => {
      if (!over) return
      const r = over.getBoundingClientRect()
      box.hidden = tip.hidden = false
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
      tip.textContent = `${over.localName} · ${Math.round(r.width)} × ${Math.round(r.height)}`
      Object.assign(tip.style, { left: `${Math.max(4, Math.min(r.left, innerWidth - tip.offsetWidth - 4))}px`, top: `${r.bottom + 28 < innerHeight ? r.bottom + 4 : Math.max(4, r.top - 28)}px` })
    }
    const at = (e: Event) => { const [el] = e.composedPath(); if (el instanceof Element && el !== document.documentElement) { over = el; draw() } }
    const on = (what: string, run: (e: Event) => void) => window.addEventListener(what, run, { capture: true, passive: false, signal: away.signal })
    const hold = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
    on('pointermove', at)
    on('scroll', draw)
    for (const what of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick', 'contextmenu', 'auxclick']) on(what, hold)
    on('click', e => { hold(e); at(e); end(true) })
    on('keydown', e => { if ((e as KeyboardEvent).key === 'Escape') { hold(e); end(false) } })
    document.documentElement.append(host)
  })
}
export const stopPicking = () => (globalThis as unknown as Shared).devflowStop?.()

/** What was picked, or with `up` what it is in. null: it is gone, or there is nothing above it. */
export function readPicked(up: boolean): Picked | null {
  const mine = globalThis as unknown as Shared, was = mine.devflowPicked
  const above = (e: Element) => e.parentElement ?? (e.getRootNode() instanceof ShadowRoot ? (e.getRootNode() as ShadowRoot).host : null)
  const el = up && was ? above(was) : was
  if (!el?.isConnected || el === document.documentElement) return null
  mine.devflowPicked = el
  const style = getComputedStyle(el), box = el.getBoundingClientRect(), round = (n: number) => Math.round(n * 10) / 10, px = (v: string) => round(parseFloat(v) || 0)
  const four = (what: string) => ['top', 'right', 'bottom', 'left'].map(s => px(style.getPropertyValue(`${what}-${s}`))) as Picked['padding']

  // Any way a colour can be written, as one pixel of it.
  const dot = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  const paint = (colors: string[]) => { dot.clearRect(0, 0, 1, 1); for (const c of colors) { dot.fillStyle = c; dot.fillRect(0, 0, 1, 1) } return [...dot.getImageData(0, 0, 1, 1).data] }
  const hex = (c: number[]) => `#${c.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')}`
  const behind: string[] = []
  let plain = true
  for (let e: Element | null = el; e; e = above(e)) {
    const s = getComputedStyle(e)
    if (s.backgroundImage !== 'none') { plain = false; break }
    behind.unshift(s.backgroundColor)
    if (paint([s.backgroundColor])[3] === 255) break
  }
  const under = ['#fff', ...behind]

  const cut = (t: string | null | undefined, to = 100) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, to)
  const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement, input = el instanceof HTMLInputElement ? el : null
  const button = !!input && ['button', 'submit', 'reset'].includes(input.type)
  const roles: Record<string, string> = {
    button: 'button', select: 'combobox', textarea: 'textbox', img: 'image', nav: 'navigation', main: 'main', ul: 'list', ol: 'list', li: 'listitem', table: 'table',
  }
  const kinds: Record<string, string> = { checkbox: 'checkbox', radio: 'radio', range: 'slider', button: 'button', submit: 'button', reset: 'button' }
  const role = el.getAttribute('role') ?? (el.matches('a[href]') ? 'link' : /^h[1-6]$/.test(el.localName) ? 'heading' : input ? kinds[input.type] ?? 'textbox' : roles[el.localName] ?? null)
  const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean), tree = el.getRootNode() as Document | ShadowRoot
  const inside = () => cut([el.textContent, ...[...el.querySelectorAll('img[alt], [aria-label]')].map(x => x.getAttribute('aria-label') ?? x.getAttribute('alt'))].join(' '))
  const name = cut(ids.map(id => tree.getElementById(id)?.textContent).join(' ')) || cut(el.getAttribute('aria-label')) || cut(el.getAttribute('alt'))
    || (field ? cut([...el.labels ?? []].map(l => l.textContent).join(' ')) || (button ? cut(input!.value) : '') : '')
    || (['link', 'button', 'heading', 'tab', 'menuitem', 'option'].includes(role ?? '') ? inside() : '') || cut(el.getAttribute('title')) || (field ? cut(el.getAttribute('placeholder')) : '')

  // Only what differs from the same element without the page's styles, which don't reach into a shadow root.
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;visibility:hidden'
  const blank = document.createElement(el.localName.includes('-') ? 'span' : el.localName)
  host.attachShadow({ mode: 'closed' }).append(blank)
  document.documentElement.append(host)
  const bare = getComputedStyle(blank)
  const PROPS = [
    'display', 'position', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'grid-template-columns', 'min-width', 'max-width', 'min-height',
    'margin', 'padding', 'border',
    'border-radius', 'background-color', 'background-image', 'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'text-transform',
    'text-decoration-line', 'white-space', 'box-shadow', 'opacity', 'overflow', 'object-fit', 'cursor',
  ]
  const plainly = (v: string) => (/^rgb\(/.test(v) ? hex(paint([v])) : v)
  const css = PROPS.map((p): [string, string] => [p, style.getPropertyValue(p)])
    .filter(([p, v]) => v && v !== bare.getPropertyValue(p) && v.length <= 300 && !(p === 'border' && /^0px/.test(v)) && !(/^min-/.test(p) && v === 'auto'))
    .map(([p, v]): [string, string] => [p, plainly(v)])
  host.remove()

  const at: string[] = []
  for (let e: Element | null = el; e; e = e.getRootNode() instanceof ShadowRoot ? (e.getRootNode() as ShadowRoot).host : null) at.unshift(mine.devflowWay(e))
  const classes = [...el.classList].slice(0, 3).map(c => `.${CSS.escape(c)}`).join('')
  return {
    label: el.localName + (classes || (el.id ? `#${CSS.escape(el.id)}` : '')), at,
    width: round(box.width), height: round(box.height), padding: four('padding'), margin: four('margin'),
    font: { family: cut(style.fontFamily.split(',')[0].replace(/["']/g, '')), size: px(style.fontSize), weight: Number(style.fontWeight) || 400, line: style.lineHeight },
    color: hex(paint([...under, style.color])), background: plain ? hex(paint(under)) : null, role, name,
    named: field ? input?.type !== 'hidden' : ['link', 'button', 'image', 'img', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'combobox', 'textbox', 'slider'].includes(role ?? ''),
    hasText: (field && !['checkbox', 'radio', 'range'].includes(input?.type ?? '')) || !!cut(el.textContent), css,
  }
}

/** Puts it in view, where a picture can be taken, and says where that is. */
export async function framePicked(): Promise<{ x: number; y: number; width: number; height: number; view: number } | null> {
  const el = (globalThis as unknown as Shared).devflowPicked
  if (!el?.isConnected) return null
  const seen = el.getBoundingClientRect()
  if (seen.top < 0 || seen.left < 0 || seen.bottom > innerHeight || seen.right > innerWidth) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  // What followed the pointer is gone only once the page is drawn again. A tab out of view isn't.
  await new Promise<void>(ok => { requestAnimationFrame(() => requestAnimationFrame(() => ok())); setTimeout(ok, 200) })
  const { x, y, width, height } = el.getBoundingClientRect()
  return { x, y, width, height, view: innerWidth }
}
