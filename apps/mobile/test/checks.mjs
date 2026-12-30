/**
 * Settings, On this phone, on an emulator (it is used as root), with the app signed in (screens.mjs) and github.ts running:
 *   node apps/mobile/test/checks.mjs [serial]
 * Each choice is made on the page; then Android is asked what it has planned and what runs. Ends as it began: on, every 15 minutes.
 * Reminders with the background off: `reminders.mjs` with that chosen (`node apps/mobile/test/checks.mjs <serial> off` only chooses it).
 */
import { APP, adb, check, failed, pid, run, sleep, until, view } from './phone.mjs'

adb('root'); await sleep(1_500); adb('wait-for-device')
adb('reverse', 'tcp:4599', 'tcp:4599')
const start = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`), home = () => adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
const log = () => adb('logcat', '-d', '-s', 'DevFlow:*')
start()
let page = await view(false)
const open = () => run(page, `location.hash = '#/settings/phone'; for (let n = 0; n < 40; n++) { await new Promise(r => setTimeout(r, 200)); if (document.querySelector('[role=switch][aria-label="Run in the background"]')) return true } return false`)
/** A switch as the person would leave it. */
const turn = async (name, on) => { await run(page, `const s = document.querySelector('[role=switch][aria-label="${name}"]'); if (s.checked !== ${on}) s.click()`); await sleep(900) }
const often = async label => {
  await run(page, `const t = [...document.querySelectorAll('.set-row')].find(r => r.textContent.includes('How often')).querySelector('button, [role=combobox]'); t.click(); await new Promise(r => setTimeout(r, 500)); [...document.querySelectorAll('[role=option]')].find(o => o.textContent.includes('${label}')).click()`)
  await sleep(900)
}
/** What WorkManager has: minutes between two checks, or null. States 0 and 1 are waiting and running. */
const planned = name => { const rows = adb('shell', `sqlite3 /data/data/${APP}/no_backup/androidx.work.workdb "select interval_duration/60000 from workspec join workname on id=work_spec_id where name='${name}' and state in (0,1)"`).split('\n').filter(Boolean); return rows.length ? Number(rows[0]) : null }
const service = () => adb('shell', 'dumpsys', 'activity', 'services', APP)
check('the page opens', await open())
await turn('Run in the background', true)
if (process.argv[3] === 'off') { await turn('Run in the background', false); console.log('The background is off.'); process.exit(0) }

await turn('Keep running', false); await turn('Only on Wi-Fi', false)
for (const [label, minutes] of [['Every 3 hours', 180], ['Every 15 minutes', 15]]) { await often(label); check(`${label.toLowerCase()} is planned`, planned('check') === minutes, String(planned('check'))) }
check('reminders are planned each day', planned('plan') === 1440, String(planned('plan')))

await turn('Only on Wi-Fi', true)
const wifi = await until('the job', () => /Transports: WIFI[\s\S]{0,400}?Required constraints:[^\n]*CONNECTIVITY/.test(adb('shell', 'dumpsys', 'jobscheduler', APP)) && 'WIFI', 6_000).catch(e => e.message)
check('Android waits for Wi-Fi', wifi === 'WIFI', wifi)
await turn('Only on Wi-Fi', false)

await turn('Run in the background', false)
check('off: no checks are planned', planned('check') === null, String(planned('check')))
check('off: reminders are still planned each day', planned('plan') === 1440)
// A day later, with the app's process gone: only the reminders are planned.
const until7 = () => run(page, `return Math.max(...(await chrome.storage.local.get('android:reminders'))['android:reminders'].map(r => r.at))`), last = await until7()
home(); await sleep(8_000); adb('shell', 'am', 'kill', APP); await until('the process ends', () => !pid(), 6_000).catch(() => {})
adb('logcat', '-c'); adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
const now = Date.now(); adb('shell', `date @${Math.floor(now / 1000) + 25 * 3600}`)
for (const m of new Set([...adb('shell', 'dumpsys', 'jobscheduler', APP).matchAll(new RegExp(`JOB (?:([\\w.]+):)?u\\d+a\\d+/(\\d+): .*${APP}/`, 'g'))].map(m => `${m[1] ?? ''} ${m[2]}`))) { const [space, id] = m.split(' '); try { adb('shell', 'cmd', 'jobscheduler', 'run', '-f', ...(space ? ['-n', space] : []), APP, id) } catch { /* done meanwhile */ } }
const planRun = await until('the plan', () => /Background run \(plan\).*/.exec(log())?.[0], 25_000).catch(e => e.message)
check('off: a day later they are planned, with the app closed', /: done/.test(planRun) && !/run \((check|keep)\)/.test(log()), planRun)
start(); page = await view(false)
check('off: they reach a day further', await until7() > last + 12 * 3_600_000, `${new Date(last).toISOString()} → ${new Date(await until7()).toISOString()}`)
adb('shell', `date @${Math.floor((Date.now()) / 1000)}`); adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
await sleep(1_500); await until('the settings', open)
await turn('Run in the background', true)

await turn('Keep running', true)
check('keep running: the service is there, with its type', /KeepRunning/.test(service()) && /isForeground=true/.test(service()) && /types=0x40000000/i.test(service()), /isForeground=.*/.exec(service())?.[0])
// Android may show it ten seconds later.
check('its notification stays', await until('it', () => /channel=running[^\n]*FOREGROUND_SERVICE/.test(adb('shell', 'dumpsys', 'notification', '--noredact')), 13_000).catch(() => false))
check('the next check has its alarm', new RegExp(`tag=\\*walarm\\*:look[\\s\\S]{0,40}|${APP}.*KeepRunning|${APP}/\\.KeepRunning`).test(adb('shell', 'dumpsys', 'alarm')))
home(); await sleep(9_000)
adb('logcat', '-c')
const look = () => adb('shell', 'am', 'start-foreground-service', '-n', `${APP}/.KeepRunning`, '-a', 'look')
look()
const ran = await until('a check', () => /Background run \(keep\).*/.exec(log())?.[0], 40_000).catch(e => e.message)
check('it checks with the app closed', /: done/.test(ran), ran)
const was = pid()
adb('shell', 'kill', '-9', was)
const back = await until('the service again', () => pid() && pid() !== was && /isForeground=true/.test(service()) && pid(), 45_000).catch(e => e.message)
check('ended by force, it comes back', /^\d+$/.test(back), `${was} → ${back}`)

start(); page = await view(false); await open()
await turn('Keep running', false)
check('turned off, the service and its notification are gone', !/isForeground=true/.test(service()) && !/channel=running/.test(adb('shell', 'dumpsys', 'notification', '--noredact')))
await often('Every 15 minutes')
process.exit(failed ? 1 : 0)
