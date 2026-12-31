import type { Locator, Page } from '@playwright/test'

/** What of a part of the page can't be read or pressed as it is: a control squashed or cut off, out of its box, or over another. */
export const squashed = (root: Locator) => root.evaluate(top => {
  const out = new Set<string>(), seen = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0 && !e.closest('[inert], .visually-hidden')
  const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')} “${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}”`
  const scrolls = (e: Element) => { for (let p = e.parentElement; p && p !== top; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true; return false }
  const box = top.getBoundingClientRect(), controls = [...top.querySelectorAll('button, a.btn, input, .control, .switch, .segmented')].filter(seen)
  for (const e of controls) {
    const b = e.getBoundingClientRect()
    if ((b.right > box.right + 1 || b.left < box.left - 1) && !scrolls(e)) out.add(`out of its box: ${name(e)}`)
    const value = e.matches('.dropdown-trigger') ? e.querySelector('.dropdown-value') : null
    if (value && value.scrollWidth > value.clientWidth + 1 && value.clientWidth < 64) out.add(`squashed to ${Math.round(value.clientWidth)}px: ${name(e)}`)
    if (e.matches('input:not([type=checkbox], [type=radio], [type=file], [type=range])') && e.clientWidth < 40 && !e.closest('.dt-pick')) out.add(`squashed to ${e.clientWidth}px: ${name(e)}`)
    const label = e.matches('.btn') ? e.querySelector('.btn-label') : null
    if (label && label.getBoundingClientRect().height > 30 && !e.matches('.icon')) out.add(`on two lines: ${name(e)}`)
  }
  if (!controls.length) out.add('nothing to see')
  // Names left with a column too thin to read.
  for (const e of [...top.querySelectorAll('.set-text, .sc-name')].filter(seen)) {
    const b = e.getBoundingClientRect(); if (b.width < 88 && b.height > 60) out.add(`a name in ${Math.round(b.width)}px: ${name(e)}`)
  }
  const alone = controls.filter(e => e.matches('button, .control, .switch') && !scrolls(e) && getComputedStyle(e).position !== 'absolute')
  for (const [i, a] of alone.entries()) for (const c of alone.slice(i + 1)) {
    if (a.contains(c) || c.contains(a) || a.parentElement !== c.parentElement) continue
    const x = a.getBoundingClientRect(), y = c.getBoundingClientRect()
    if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2) out.add(`over each other: ${name(a)} and ${name(c)}`)
  }
  return [...out]
})

/** Every window as wide as this, as if its edge was dragged there. */
export const makeWide = (app: Page, width: number) => app.evaluate(w => {
  const style = document.getElementById('test-width') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'test-width' }))
  style.textContent = `.win { width: ${w}px !important; left: 60px !important }`
}, width)
