// The phone's page: Android first, then the app.
import './chrome'
import '@devflow/app/styles/styles'
import './mobile.css'
import { setFollowsGitHub } from '@devflow/core/github/automation'
import { mountApp } from '@devflow/app/shell/mount'
import { stepBack } from '@devflow/kit/routing/router'
import { PHONE } from '@devflow/kit/routing/thisPhone'
import { setPlaysSounds } from '@devflow/core/notify/notify'
import { closeFront } from '@devflow/ui/windows/ask'
import { googleSetUp } from './google'
import { call } from './native'

setFollowsGitHub(false)
setPlaysSounds(false)
PHONE.current = { google: googleSetUp(), state: () => call('phone_state'), ask: what => call('phone_ask', { what }), choose: checks => call('phone_checks', { checks }) }
mountApp('phone')

/** Android's Back (MainActivity.kt): what lies on top goes first, a menu, then a window, then the page. False: at the start.
    The app's own steps are counted, because the web view's canGoBack leaves out those no finger made, like a notification's page. */
Object.assign(window, { devflowBack() {
  const menu = [...document.querySelectorAll<HTMLElement>('.menu, .popover, [role="listbox"]')].filter(e => e.checkVisibility()).pop()
  const escape = (e: Element | null) => !!e && !e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  if (menu && (escape(document.activeElement) || escape(menu))) return true
  return closeFront() || stepBack()
} })

/** The start goes once there is a page under it and its mark has moved in. A reload (another workspace) starts without it. */
const splash = document.getElementById('splash')!, SEEN = 'devflow-started'
if (sessionStorage.getItem(SEEN)) splash.remove()
else {
  sessionStorage.setItem(SEEN, '1')
  const began = performance.now(), MOVED_IN = 750, AT_MOST = 6000
  const look = () => {
    const past = performance.now() - began
    if (past < AT_MOST && (past < MOVED_IN || !document.querySelector('.page, .signin'))) return void setTimeout(look, 50)
    splash.dataset.gone = ''
    setTimeout(() => splash.remove(), 500)
  }
  look()
}

/** Android's own bars: the one at the top goes on from the page's dark top, the one at the bottom from the page. Signing in has no dark top. */
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
function colourOf(name: string) {
  probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name)
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return { r, g, b }
}
function colourBars() {
  const root = document.documentElement, dark = root.dataset.theme === 'dark', plain = 'signin' in root.dataset
  void call('bars', { top: { ...colourOf(plain ? '--bg-page' : '--hero'), dark: dark || !plain }, bottom: { ...colourOf('--bg-page'), dark } })
}
new MutationObserver(colourBars).observe(document.documentElement, { attributeFilter: ['data-theme', 'data-palette', 'data-signin'] })
colourBars()
