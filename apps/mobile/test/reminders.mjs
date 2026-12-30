/**
 * On an emulator (its clock is moved): a reminder rings at its minute with the app's process gone, its Done button checks
 * the habit off with the app still closed, and a tap opens the app where the reminder leads. Needs github.ts running and
 * the phone signed in (screens.mjs): node apps/mobile/test/reminders.mjs [serial]
 */
import { APP, adb, check, failed, pid, run, sleep, until, view } from './phone.mjs'

const log = () => adb('logcat', '-d', '-s', 'DevFlow:*')
const clock = () => Number(adb('shell', 'date', '+%s')) * 1000
const setClock = at => adb('shell', `date @${Math.floor(at / 1000)}`)
const kill = async () => { adb('shell', 'am', 'kill', APP); await until('the process ends', () => !pid(), 6_000).catch(() => {}) }
const start = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`)
const stored = async (page, key) => run(page, `return (await chrome.storage.local.get('${key}'))['${key}'] ?? []`)
// Grey rows stand in while the page loads: those aren't habits.
const done = page => run(page, `location.hash = '#/routine'; for (let n = 0; n < 40; n++) { await new Promise(r => setTimeout(r, 300)); if (n > 3 && document.querySelector('.habit-row:not(.skel *)') && !document.querySelector('.skel .habit-row')) break } return [...document.querySelectorAll('.habit-row')].map(r => r.dataset.state + ' ' + r.querySelector('.routine-habit-title').textContent)`)

adb('root'); await sleep(1_500); adb('wait-for-device')
adb('reverse', 'tcp:4599', 'tcp:4599')
start()
let page = await view(false)
const coming = await until('a plan', async () => { const p = await stored(page, 'android:reminders'); return p.length > 3 && p })
console.log(coming.slice(0, 7).map(r => `      ${new Date(r.at).toString().slice(0, 21)}  ${r.input.title}  [${r.popup ? r.popup.buttons.map(b => b.title).join(', ') : 'listed only'}]`).join('\n'))
check('the coming week is planned, in order', coming.at(-1).at - coming[0].at > 5 * 86_400_000 && coming.every((r, i) => !i || coming[i - 1].at <= r.at), `${coming.length}`)
const target = coming.find(r => r.at > clock() + 60_000 && r.popup?.buttons[0]?.title === 'Done')
if (!target) { console.log('FAIL no habit with a Done button is planned'); process.exit(1) }

adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
await until('the plan on leaving', () => /Background run \(leave\): done/.test(log()), 25_000).catch(e => console.log(e.message))
adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
adb('logcat', '-c')
setClock(target.at - 25_000)
await sleep(9_000)
await kill()
check('the app’s process is gone before the time', !pid(), pid())
const told = await until('the reminder', () => /Reminders told: \d+/.exec(log())?.[0], 40_000).catch(e => e.message)
const late = clock() - target.at
check('Android rings it with the app closed', /told/.test(told) && late < 15_000, `${told}, ${Math.round(late / 1000)} s after`)
const shown = () => adb('shell', 'dumpsys', 'notification', '--noredact')
check('the notification is there', shown().includes(target.input.title), target.input.title)

// Its Done button, pressed in the notification shade.
adb('logcat', '-c')
adb('shell', 'cmd', 'statusbar', 'expand-notifications')
await sleep(1_500)
const screen = () => { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); return adb('shell', 'cat', '/sdcard/ui.xml') }
const press = async (what, open) => {
  const spot = xml => { const m = new RegExp(`text="${what}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i').exec(xml); return m && [(+m[1] + +m[3]) / 2, (+m[2] + +m[4]) / 2].map(Math.round) }
  let at = spot(screen())
  if (!at && open) { const t = spot2(screen(), open); if (t) { adb('shell', 'input', 'swipe', t[0], t[1], t[0], t[1] + 350, '300'); await sleep(1_000); at = spot(screen()) } }
  if (at) adb('shell', 'input', 'tap', ...at.map(String))
  return !!at
}
function spot2(xml, t) { const m = new RegExp(`text="${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(xml); return m && [(+m[1] + +m[3]) / 2, (+m[2] + +m[4]) / 2].map(Math.round) }
check('its Done button is pressed', await press('Done', target.input.title))
await sleep(7_000)
adb('shell', 'cmd', 'statusbar', 'collapse')
check('the app stayed closed', !new RegExp(`topResumedActivity.*${APP}`).test(adb('shell', 'dumpsys', 'activity', 'activities')))
start(); page = await view(false)
const name = target.input.title.replace(/^Time for /, '').replace(/ in \d+ min$/, '')
const rows = await done(page)
check('the habit is checked off', rows.some(r => r === `done ${name}`), rows.join(' | '))
const listed = await run(page, `const open = n => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }); for (const { name } of await indexedDB.databases()) { const d = await open(name); if (d.objectStoreNames.contains('notifications')) { const all = await new Promise(ok => { const r = d.transaction('notifications').objectStore('notifications').getAll(); r.onsuccess = () => ok(r.result) }); d.close(); const hit = all.find(n => n.id === '${target.id}' || n.title === ${JSON.stringify(target.input.title)}); if (hit) return { read: hit.read, popup: hit.popup } } else d.close() } return null`)
check('it is in DevFlow’s list, read', listed?.read === 1 && listed.popup === true, JSON.stringify(listed))

// A tap on the next one opens the app at it. Alone in the shade: several are a group, looked at after.
const clearShade = () => adb('shell', 'service', 'call', 'notification', '1')
clearShade()
const next = (await stored(page, 'android:reminders')).find(r => r.at > clock() + 60_000 && r.popup)
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(4_000)
adb('logcat', '-c'); setClock(next.at - 6_000)
await until('the next reminder', () => /Reminders told/.test(log()), 25_000).catch(e => console.log(e.message))
await sleep(500); await kill()
adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(1_500)
const tap = spot2(screen(), next.input.title)
if (tap) adb('shell', 'input', 'tap', ...tap.map(String))
page = await view(false)
const hash = await until('the page it leads to', async () => { const h = await run(page, `return location.hash`); return h.includes(next.input.route.split('?')[0]) && h }, 15_000).catch(e => e.message)
check('a tap opens the app there', !!tap && hash.startsWith('#/'), `${next.input.title}: ${hash}`)

// Two at once fold into a group that opens the list.
await run(page, `for (const id of ['one', 'two']) await chrome.notifications.create('test-' + id, { title: 'Test ' + id, message: 'x' })`)
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(1_000)
adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await sleep(1_800)
const group = spot2(screen(), 'Test two') // its header only unfolds it
if (group) adb('shell', 'input', 'tap', ...group.map(String))
const list = await until('the list', async () => { const h = await run(page, `return location.hash`); return h === '#/notifications' && h }, 8_000).catch(e => e.message)
check('a tap on several opens the list', list === '#/notifications', list)
clearShade()

adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
console.log(adb('logcat', '-d', '-s', 'DevFlowPage:*', 'DevFlowBackground:*', 'AndroidRuntime:E', 'DevFlow:W').split('\n').filter(l => !l.startsWith('---')).slice(-8).join('\n'))
process.exit(failed ? 1 : 0)
