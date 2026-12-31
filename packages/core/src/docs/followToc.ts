/**
 * The line beside "On this page": it runs from section to section, bends in and out with the headings'
 * levels and fills as the doc is read, with one dot at the section being read. Used by the editor and by the reader. Self-contained on purpose: exported docs carry it
 * as text (`followToc.toString()`), so it must not use anything from outside.
 * `layout` measures again after the list has changed; `undo` takes it all away.
 */
export function followToc(nav: HTMLElement, headingAt: (i: number) => Element | null | undefined): { layout: () => void; undo: () => void } {
  const make = (tag: string, cls: string, parent: Element) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    el.setAttribute('class', cls)
    parent.append(el)
    return el
  }
  const svg = make('svg', 'toc-line', nav)
  svg.setAttribute('aria-hidden', 'true')
  // The line is faint where the reading began and full where it is now.
  const ink = make('linearGradient', 'toc-ink', svg)
  ink.id = 'toc-ink'
  ink.setAttribute('gradientUnits', 'userSpaceOnUse')
  ;[['0', '0.4'], ['1', '1']].forEach(([offset, opacity]) => { const stop = make('stop', '', ink); stop.setAttribute('offset', offset); stop.setAttribute('stop-opacity', opacity) })
  const track = make('path', 'toc-track', svg), fill = make('path', 'toc-fill', svg) as SVGPathElement
  fill.setAttribute('stroke', 'url(#toc-ink)')
  const dot = make('circle', 'toc-dot', svg)
  dot.setAttribute('r', '4.5')
  const read = document.createElement('span')
  read.className = 'toc-read'
  read.ariaHidden = 'true'
  nav.querySelector('.toc-title')?.append(read)
  const still = matchMedia('(prefers-reduced-motion: reduce)')

  let links: HTMLElement[] = [], rows: { x: number; y: number }[] = [], total = 0
  let shown = -1, target = 0, current = -1, picked = -1, frame = 0, last = 0

  const draw = () => {
    fill.style.strokeDasharray = `${shown} ${total + 1}`
    const p = fill.getPointAtLength(shown)
    dot.setAttribute('cx', String(p.x)); dot.setAttribute('cy', String(p.y))
    ink.setAttribute('x1', '0'); ink.setAttribute('x2', '0')
    ink.setAttribute('y1', String(rows[0].y)); ink.setAttribute('y2', String(Math.max(p.y, rows[0].y + 1)))
  }
  // The line eases to where the reading is, so a jump runs along it, bends and all.
  const step = (now: number) => {
    const passed = Math.min(64, now - last)
    last = now
    shown += (target - shown) * (1 - Math.exp(-passed / 70))
    if (Math.abs(target - shown) < 0.3) shown = target
    draw()
    frame = shown === target ? 0 : requestAnimationFrame(step)
  }

  /** What scrolls the doc: the nearest scrolling box around it, outside the shadow root too, or the page. */
  const scrollerOf = (from: Element): Element => {
    let el: Element | null = from
    while (el) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
      const up: Node | null = el.assignedSlot ?? el.parentNode
      el = up instanceof ShadowRoot ? up.host : up instanceof Element ? up : null
    }
    return document.scrollingElement ?? document.documentElement
  }

  const update = () => {
    if (!total) return
    const headings = links.map((_, i) => headingAt(i))
    const first = headings.find(h => h)
    if (!first) return
    const box = scrollerOf(first), page = box === document.scrollingElement || box === document.documentElement
    const top = page ? 0 : box.getBoundingClientRect().top, height = page ? innerHeight : box.clientHeight
    const room = box.scrollHeight - height, left = room - box.scrollTop
    // The eye is about a quarter down the screen. Over the last screenful it moves to the bottom, so the last sections get their turn.
    const tail = room > 0 ? Math.max(0, 1 - left / Math.min(room, height)) : 0
    const eye = top + height * (0.25 + 0.75 * tail)
    read.textContent = `${room > 0 ? Math.round(100 * Math.min(1, Math.max(0, box.scrollTop / room))) : 100}%`
    const tops = headings.map(h => h?.getBoundingClientRect().top ?? Infinity)
    let at = 0
    tops.forEach((y, i) => { if (y <= eye + 1) at = i })
    if (picked >= 0 && picked < links.length) at = picked
    const y = rows[at].y
    // The line only ever goes down, so the length at a height can be halved down to.
    let low = 0, high = total
    for (let i = 0; i < 14; i++) { const mid = (low + high) / 2; if (fill.getPointAtLength(mid).y < y) low = mid; else high = mid }
    target = high
    if (at !== current || !links[at].hasAttribute('aria-current')) {
      current = at
      links.forEach((a, i) => {
        if (i === at) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current')
      })
      // A long list scrolls along on its own, without moving the page.
      const aside = nav.parentElement
      if (aside && aside.scrollHeight > aside.clientHeight) {
        const a = links[at].getBoundingClientRect(), b = aside.getBoundingClientRect()
        if (a.top < b.top + 32) aside.scrollTop -= b.top + 32 - a.top
        else if (a.bottom > b.bottom - 32) aside.scrollTop += a.bottom - b.bottom + 32
      }
    }
    if (shown < 0 || still.matches) { cancelAnimationFrame(frame); frame = 0; shown = target; draw() }
    else if (!frame && shown !== target) { last = performance.now(); frame = requestAnimationFrame(step) }
  }

  const layout = () => {
    links = Array.from(nav.querySelectorAll<HTMLElement>('li > a'))
    const was = total ? shown / total : -1
    if (!links.length || !nav.offsetHeight) { total = 0; return }
    // Level with a title's first line, also where it runs over two.
    const look = getComputedStyle(links[0]), drop = parseFloat(look.paddingTop) + parseFloat(look.lineHeight) / 2
    rows = links.map(a => ({ x: 8 + 12 * Number(a.parentElement!.dataset.depth || 0), y: a.offsetTop + drop }))
    let d = `M${rows[0].x} ${rows[0].y}`
    rows.forEach((r, i) => {
      const n = rows[i + 1]
      if (!n) return
      if (n.x === r.x) { d += `V${n.y}`; return }
      const from = n.y - 22, to = n.y - 6, mid = (from + to) / 2
      d += `V${from}C${r.x} ${mid} ${n.x} ${mid} ${n.x} ${to}V${n.y}`
    })
    track.setAttribute('d', d)
    fill.setAttribute('d', d)
    total = fill.getTotalLength()
    if (was >= 0) { shown = was * total; draw() }
    update()
  }

  // A pick stays marked, also where the doc can't scroll far enough for it, until the reader scrolls by hand.
  const onClick = (e: Event) => { const i = links.findIndex(a => a.contains(e.target as Node)); if (i >= 0) { picked = i; update() } }
  // A click leaves no focus ring behind on a section that is no longer the one being read; the keyboard still gets its ring.
  const onPress = (e: Event) => {
    if (!(e.target as Element).closest('a')) return
    e.preventDefault()
    const held = (nav.getRootNode() as Document | ShadowRoot).activeElement
    if (held && nav.contains(held)) (held as HTMLElement).blur()
  }
  const onHand = (e: Event) => { if (picked >= 0 && !e.composedPath().includes(nav)) { picked = -1; update() } }
  const hands = ['wheel', 'touchmove', 'pointerdown', 'keydown']
  nav.addEventListener('click', onClick)
  nav.addEventListener('mousedown', onPress)
  hands.forEach(t => addEventListener(t, onHand, { capture: true, passive: true }))
  addEventListener('scroll', update, { capture: true, passive: true })
  const sizes = new ResizeObserver(layout)
  sizes.observe(nav)
  const text = headingAt(0)?.parentElement
  if (text) sizes.observe(text)
  layout()
  return {
    layout,
    undo: () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      nav.removeEventListener('click', onClick)
      nav.removeEventListener('mousedown', onPress)
      hands.forEach(t => removeEventListener(t, onHand, { capture: true }))
      removeEventListener('scroll', update, { capture: true })
      svg.remove(); read.remove()
    },
  }
}
