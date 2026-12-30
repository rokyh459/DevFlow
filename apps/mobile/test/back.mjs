/** Android's Back button closes what is open, then goes a page back, then leaves the app. The phone has to be signed in (screens.mjs): node apps/mobile/test/back.mjs [serial] */
import { adb, run, view, APP, sleep, check, failed, pid } from './phone.mjs'

adb('shell','am','start','-W','-n',`${APP}/.MainActivity`); let p = await view(false); await sleep(2500)
const at = () => run(p, `return location.hash.split('?')[0] + ' ' + document.querySelectorAll('.win:not([data-minimized])').length`)
const go = async h => { await run(p, `location.hash='#/${h}'`); await sleep(1500) }
const press = async s => { await run(p, `document.querySelectorAll('${s}')[0].click()`); await sleep(1300) }
const back = async () => { adb('shell','input','keyevent','KEYCODE_BACK'); await sleep(1500) }
const on = () => new RegExp(`topResumedActivity.*${APP}`).test(adb('shell','dumpsys','activity','activities'))
const is = async (what, want) => { const s = await at(); check(what, s === want && on(), `${s}${on() ? '' : ', app left'}`) }
await go('home'); await go('routine'); await press('.habit-row .row-open'); await is('a habit’s history opens', '#/routine 1')
await back(); await is('Back closes it', '#/routine 0')
await press('.habit-row .row-open'); await go('notifications'); await is('another page puts it away', '#/notifications 0')
await go('home'); await press('.home-list [data-testid=task-row] .row-open'); await is('a task opens', '#/home 1')
await back(); await is('Back closes it', '#/home 0')
await back(); await is('Back again goes a page back', '#/notifications 0')
const was = pid(); for (let i = 0; i < 40 && on(); i++) { adb('shell','input','keyevent','KEYCODE_BACK'); await sleep(500) }
check('Back at the start leaves the app, without ending it', !on() && pid() === was)
process.exit(failed ? 1 : 0)
