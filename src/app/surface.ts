import { openPage } from '../background/pages'

/** Where the app runs: the full tab (or the side panel, the same page) or the toolbar popup. Set once, before the first render. */
export type Surface = 'tab' | 'popup'
export const SURFACE: { current: Surface } = { current: 'tab' }
export const inPopup = () => SURFACE.current === 'popup'
/** The popup's app runs in a frame of popup.html: closing it means closing that. */
export const closePopup = () => (window.top ?? window).close()

/**
 * Some things can't happen in the popup: a file picker or a sign-in window takes the focus, and Chrome closes the
 * popup when it loses it. There, they move to a tab at the same page; elsewhere `then` runs.
 */
export async function inTab(then?: () => void, page = location.hash) {
  if (!inPopup()) return then?.()
  await openPage(page)
  closePopup()
}
