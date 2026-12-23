// The phone's page: Android first, then the app.
import './chrome'
import '../../src/app/styles'
import './mobile.css'
import { setFollowsGitHub } from '../../src/core/github/automation'
import { mountApp } from '../../src/app/mount'
import { stepBack } from '../../src/app/router'
import { PHONE } from '../../src/app/thisPhone'
import { setPlaysSounds } from '../../src/core/notify/notify'
import { closeFront } from '../../src/ui/Windows'
import { call } from './native'

setFollowsGitHub(false)
setPlaysSounds(false)
PHONE.current = { state: () => call('phone_state'), ask: what => call('phone_ask', { what }) }
mountApp('phone')

/** Android's Back (MainActivity.kt): what lies on top goes first, a menu, then a window, then the page. False: at the start.
    The app's own steps are counted, because the web view's canGoBack leaves out those no finger made, like a notification's page. */
Object.assign(window, { devflowBack() {
  const menu = [...document.querySelectorAll<HTMLElement>('.menu, .popover, [role="listbox"]')].filter(e => e.checkVisibility()).pop()
  const escape = (e: Element | null) => !!e && !e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  if (menu && (escape(document.activeElement) || escape(menu))) return true
  return closeFront() || stepBack()
} })

/** Android's own bars take the page's colour, as the theme sets it. */
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
function colourBars() {
  probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg-page')
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  void call('bars', { r, g, b, dark: document.documentElement.dataset.theme === 'dark' })
}
new MutationObserver(colourBars).observe(document.documentElement, { attributeFilter: ['data-theme'] })
colourBars()
