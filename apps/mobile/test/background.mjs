/**
 * Proof that the hidden web view works, on a phone or emulator with a debug build installed:
 *   node apps/mobile/test/background.mjs [adb serial]
 * It checks that the page and the background share storage, database and messages, then ends the app's process and
 * lets Android start only the background job. It leaves nothing in the app but one key in a database of its own.
 */
import { APP, adb, check, failed, pid, run, sleep, until, view } from './phone.mjs'

const DB = `const db = await new Promise((ok, no) => { const r = indexedDB.open('devflow-proof', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) });
  const put = v => new Promise((ok, no) => { const t = db.transaction('s', 'readwrite'); t.objectStore('s').put(v, 'k'); t.oncomplete = () => ok(); t.onerror = () => no(t.error) });
  const get = () => new Promise((ok, no) => { const r = db.transaction('s').objectStore('s').get('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) });`

const mark = `m${Date.now()}`
adb('shell', 'am', 'force-stop', APP)
adb('logcat', '-c')
adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`)

const page = await view(false), background = await view(true)
check('both web views run', true)
await run(page, `${DB} await put('${mark}'); db.close()`)
const seen = await run(background, `${DB} const v = await get(); db.close(); return v`)
check('the background reads the page’s database', seen === mark, seen)
await run(background, `await chrome.storage.session.set({ proof: '${mark}' })`)
const kept = await run(page, `return (await chrome.storage.session.get('proof')).proof`)
check('storage is shared', kept === mark, kept)
const answer = await run(page, `return Promise.race([chrome.runtime.sendMessage({ type: 'devflow:backup-state' }), new Promise(r => setTimeout(r, 8000, 'no answer'))])`)
check('the background answers the page’s messages', answer?.ok === true, JSON.stringify(answer))

// Away from the screen, then no process at all.
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
await sleep(9_000)
adb('shell', 'am', 'kill', APP)
await until('the process ends', async () => !pid()).catch(() => {})
check('the app’s process is gone', !pid(), pid())
adb('logcat', '-c')
const jobs = [...new Set([...adb('shell', 'dumpsys', 'jobscheduler', APP).matchAll(new RegExp(`JOB (?:([\\w.]+):)?u\\d+a\\d+/(\\d+): .*${APP}/`, 'g'))].map(m => `${m[1] ?? ''} ${m[2]}`))]
check('Android has the check planned', jobs.length > 0, jobs.join(', '))
// WorkManager leaves out a check that isn't due, even a forced one. An emulator's clock can be moved; a phone's can't.
const emulator = adb('shell', 'getprop', 'ro.kernel.qemu') === '1' || adb('shell', 'getprop', 'ro.boot.qemu') === '1'
if (emulator) {
  adb('root'); await sleep(2_000); adb('wait-for-device')
  adb('shell', 'settings', 'put', 'global', 'auto_time', '0')
  adb('shell', `date @${Math.floor(Date.now() / 1000) + 16 * 60}`)
  for (const j of jobs) { const [space, id] = j.split(' '); console.log('     ', adb('shell', 'cmd', 'jobscheduler', 'run', '-f', ...(space ? ['-n', space] : []), APP, id)) }
} else console.log('      waiting for Android to start it, up to 30 minutes')
const log = await until('a background run with the app closed', async () => /Background run \(check\).*/.exec(adb('logcat', '-d', '-s', 'DevFlow:*'))?.[0], emulator ? 40_000 : 30 * 60_000).catch(e => e.message)
if (emulator) adb('shell', 'settings', 'put', 'global', 'auto_time', '1')
check('the background runs with the app closed', /: done/.test(log), log)
check('without a screen', !new RegExp(`topResumedActivity.*${APP}`).test(adb('shell', 'dumpsys', 'activity', 'activities')))
const errors = adb('logcat', '-d', '-s', 'DevFlowPage:*', 'DevFlowBackground:*', 'AndroidRuntime:E').split('\n').filter(l => !l.startsWith('---------'))
console.log(errors.length ? `\nIn the log:\n${errors.slice(0, 30).join('\n')}` : '\nNothing in the log.')
process.exit(failed ? 1 : 0)
