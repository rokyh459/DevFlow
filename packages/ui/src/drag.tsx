/* What the lists put in order by their 6-dot handles share (the sidebar's edit mode, the tasks made from a note). */

/** Top of an element inside `root`, from layout offsets (unaffected by transforms mid-animation). */
export function offsetIn(el: HTMLElement, root: HTMLElement) {
  let top = 0
  for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) top += n.offsetTop
  return top
}
export const translateY = (el: HTMLElement) => {
  const t = getComputedStyle(el).transform
  return t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0
}
/** How far a list scrolls by itself while something is held near its top or bottom edge. */
export function edgeSpeed(scroller: HTMLElement, clientY: number) {
  const v = scroller.getBoundingClientRect(), edge = 40
  return clientY < v.top + edge ? -Math.ceil((v.top + edge - clientY) / 5) : clientY > v.bottom - edge ? Math.ceil((clientY - v.bottom + edge) / 5) : 0
}
/** The list with one of it right after another (null: first). */
export function placeAfter(list: readonly string[], item: string, after: string | null): string[] {
  const rest = list.filter(x => x !== item)
  rest.splice(after === null ? 0 : rest.indexOf(after) + 1, 0, item)
  return rest
}
export const GripDots = () => (
  <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" fill="currentColor">
    <circle cx="3" cy="3" r="1.25" /><circle cx="7" cy="3" r="1.25" /><circle cx="3" cy="7" r="1.25" />
    <circle cx="7" cy="7" r="1.25" /><circle cx="3" cy="11" r="1.25" /><circle cx="7" cy="11" r="1.25" />
  </svg>
)
