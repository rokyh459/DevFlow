/**
 * What the reader does with a script: tabs become a tab list, code blocks get a copy button, "On this page"
 * marks the section being read, and #links scroll inside the doc. Self-contained on purpose: the page kit and
 * exported docs carry it as text (`enhanceReader.toString()`), so it must not use anything from outside.
 * Returns a function that undoes the listeners.
 */
export function enhanceReader(root: Document | ShadowRoot): () => void {
  const cleanups: (() => void)[] = []

  root.querySelectorAll<HTMLElement>('.tabs:not([data-enhanced])').forEach((tabs, n) => {
    const panels = Array.from(tabs.children).filter((c): c is HTMLElement => c.classList.contains('tabs-panel'))
    if (!panels.length) return
    const list = document.createElement('div')
    list.className = 'tabs-list'
    list.setAttribute('role', 'tablist')
    const buttons = panels.map((panel, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'tabs-tab'
      b.setAttribute('role', 'tab')
      b.id = `tab-${n}-${i}`
      b.textContent = panel.querySelector('.tabs-title')?.textContent || `Tab ${i + 1}`
      panel.setAttribute('role', 'tabpanel')
      panel.setAttribute('aria-labelledby', b.id)
      list.append(b)
      return b
    })
    const show = (k: number, focus = false) => {
      buttons.forEach((b, i) => { b.setAttribute('aria-selected', String(i === k)); b.tabIndex = i === k ? 0 : -1 })
      panels.forEach((p, i) => { p.hidden = i !== k })
      if (focus) buttons[k].focus()
    }
    buttons.forEach((b, i) => {
      b.addEventListener('click', () => show(i))
      b.addEventListener('keydown', e => {
        const k = e.key === 'ArrowRight' ? (i + 1) % buttons.length : e.key === 'ArrowLeft' ? (i - 1 + buttons.length) % buttons.length : e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : -1
        if (k >= 0) { e.preventDefault(); show(k, true) }
      })
    })
    tabs.prepend(list)
    tabs.setAttribute('data-enhanced', '')
    show(0)
  })

  root.querySelectorAll<HTMLElement>('.code-block:not([data-enhanced])').forEach(block => {
    const code = block.querySelector('pre')
    if (!code) return
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'code-copy'
    b.textContent = 'Copy'
    b.addEventListener('click', () => {
      navigator.clipboard?.writeText(code.textContent || '').then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy' }, 1500) }, () => { b.textContent = 'Can’t copy' })
    })
    block.append(b)
    block.setAttribute('data-enhanced', '')
  })

  const byId = (id: string) => ('getElementById' in root ? root.getElementById(id) : null) as HTMLElement | null
  const onClick = (e: Event) => {
    // A pick in the bar's lists, or a click elsewhere, closes an open list.
    Array.from(root.querySelectorAll<HTMLDetailsElement>('.reader-pop[open]')).forEach(d => {
      if (!d.contains(e.target as Node) || (e.target as HTMLElement).closest?.('a')) d.open = false
    })
    const link = (e.target as HTMLElement).closest?.('a[href^="#"]')
    const href = link?.getAttribute('href') ?? ''
    // "#/…" is an app route, not a place in the doc.
    if (!link || href.startsWith('#/') || href === '#') return
    const target = byId(decodeURIComponent(href.slice(1)))
    if (!target) return
    e.preventDefault()
    target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  root.addEventListener('click', onClick)
  cleanups.push(() => root.removeEventListener('click', onClick))

  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('.toc a[href^="#"]'))
  const headings = links.map(a => byId(decodeURIComponent(a.getAttribute('href')!.slice(1)))).filter((h): h is HTMLElement => !!h)
  if (headings.length && typeof IntersectionObserver !== 'undefined') {
    const visible = new Set<Element>()
    const mark = (h: Element) => links.forEach(a => { if (a.getAttribute('href') === `#${h.id}`) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current') })
    mark(headings[0])
    // A heading counts as current once it reaches the top quarter of the screen, where the eye is.
    const io = new IntersectionObserver(entries => {
      for (const e of entries) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target) }
      const first = headings.find(h => visible.has(h))
      if (first) mark(first)
    }, { rootMargin: '0px 0px -75% 0px' })
    headings.forEach(h => io.observe(h))
    cleanups.push(() => io.disconnect())
  }
  return () => cleanups.forEach(f => f())
}
