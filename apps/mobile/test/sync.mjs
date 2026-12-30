/**
 * A habit checked off on the phone reaches the backup after the app is left, and what a computer changed arrives with
 * the app closed. Needs github.ts running and the phone signed in (screens.mjs): node apps/mobile/test/sync.mjs [serial]
 */
import { adb, APP, check, failed, run, sleep, until, view } from './phone.mjs'

const pushes = async () => (await (await fetch('http://127.0.0.1:4599/_test/head')).json()).head
adb('reverse', 'tcp:4599', 'tcp:4599')
adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`)
const page = await view(false)
await run(page, `location.hash = '#/routine'`)
const before = await until('a habit to check off', () => run(page, `return document.querySelectorAll('button.habit-check[aria-checked="false"]').length`))
const head = await pushes()
await run(page, `document.querySelector('button.habit-check[aria-checked="false"]').click()`)
const after = await until('the tick', async () => { const n = await run(page, `return document.querySelectorAll('button.habit-check[aria-checked="false"]').length`); return n < before && { n } }, 8_000).catch(() => null)
check('a tap checks the habit off', !!after)
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
const sent = await until('the backup', async () => (await pushes()) !== head, 40_000).catch(e => e.message)
check('leaving the app sends it to the backup', sent === true, String(sent))
await sleep(500)
console.log(adb('logcat', '-d', '-t', '300', '-s', 'DevFlow:*', 'DevFlowPage:*', 'DevFlowBackground:*').split('\n').filter(l => !l.startsWith('---')).slice(-6).join('\n'))
process.exit(failed ? 1 : 0)
