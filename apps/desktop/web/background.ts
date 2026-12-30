// The hidden window that does what the extension's service worker does: backups, notifications, approvals, agents.
import { fireStartEvents } from './chrome'
import { setPageDraw } from '@devflow/core/drawing/offscreen'
import { catchUp, startLink } from './link'

// A page can draw diagrams itself; in the extension the worker asks the offscreen document.
setPageDraw((text, svg) => import('@devflow/core/drawing/draw').then(m => m.draw(text, svg)))
await catchUp().catch(e => console.warn('link:', e))
// After the worker's listeners are in place, as Chrome fires these once it has run the worker's script.
const { appAnswers } = await import('@devflow/worker')
await fireStartEvents()
await startLink(appAnswers).catch(e => console.warn('link:', e))
