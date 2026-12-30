/** Signs in to the tests' GitHub (github.ts) and takes a picture of each screen: node apps/mobile/test/screens.mjs <folder> [serial] */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const [, , out, serial] = process.argv
process.argv[2] = serial ?? ''
const { APP, adb, run, sleep, until, view } = await import('./phone.mjs')
mkdirSync(out, { recursive: true })
const shot = name => writeFileSync(`${out}/${name}.png`, execFileSync('adb', [...(serial ? ['-s', serial] : []), 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }))

adb('reverse', 'tcp:4599', 'tcp:4599')
adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`)
const page = await view(false)
const first = await until('the first screen', () => run(page, `return document.querySelector('.signin') ? 'sign-in' : document.querySelector('.phone-tabs') ? 'tabs' : ''`))
if (first === 'sign-in') {
  await run(page, `await chrome.storage.local.set({ devflow_auth: { token: 'ghp_fake', login: 'octo', name: null, avatarUrl: null, method: 'token' } })`)
}
await until('Overview', () => run(page, `return !!document.querySelector('.phone-tabs')`))
const go = (hash, wait = 1500) => run(page, `location.hash = '#/${hash}'`).then(() => sleep(wait))
for (const theme of ['light', 'dark']) {
  adb('shell', 'cmd', 'uimode', 'night', theme === 'dark' ? 'yes' : 'no')
  await go('home', 2500); shot(`overview-${theme}`)
  await go('routine'); shot(`routine-${theme}`)
  await go('notifications'); shot(`notifications-${theme}`)
  if (theme === 'light') {
    await go('routine?view=week', 3000); shot('routine-week')
    await go('routine?view=month', 2000); shot('routine-month')
    await go('routine'); await run(page, `[...document.querySelectorAll('.day-view button')].find(b => b.textContent === 'Plan').click()`); await sleep(1200); shot('plan')
    await run(page, `[...document.querySelectorAll('.day-view button')].find(b => b.textContent === 'Habits').click()`)
    const start = await run(page, `return document.querySelector('.routine-card a[href*="routine/run/"]')?.getAttribute('href').slice(2)`)
    if (start) { await go(start); shot('run') }
    await go('projects'); shot('projects')
    const project = await run(page, `return document.querySelector('a.row-open[href*="projects/"]').getAttribute('href').slice(2)`)
    await go(project, 2000); shot('project')
    await run(page, `document.querySelector('button.row-open').click()`); await sleep(1800); shot('task')
    const edits = await run(page, `return [...document.querySelectorAll('.sheet-body :is(input:not([type=checkbox]), textarea, [contenteditable=true], .dropdown-trigger), .sheet-body form')].length`)
    console.log(edits ? `FAIL the task can be edited: ${edits} fields` : 'ok   the task is only to read')
    await go('settings'); shot('settings')
    await go('settings/phone'); shot('settings-phone')
    await go('settings/notifications'); shot('settings-notifications')
    await go('github'); shot('on-the-computer')
  }
}
adb('shell', 'cmd', 'uimode', 'night', 'no')
const small = await run(page, `location.hash = '#/routine'; await new Promise(r => setTimeout(r, 1200)); return [...document.querySelectorAll('a, button, input')].filter(e => e.offsetParent && !e.classList.contains('row-open')).map(e => { const b = e.getBoundingClientRect(), more = -2 * (parseFloat(getComputedStyle(e, '::after').top) || 0) * (getComputedStyle(e, '::after').position === 'absolute' ? 1 : 0); return [Math.round(b.width + more), Math.round(b.height + more), e.getAttribute('aria-label') ?? e.textContent.trim()] }).filter(([w, h]) => h < 36 || w < 36).map(x => x.join(' ')).slice(0, 30)`)
console.log(small.length ? `Small to tap:\n${small.join('\n')}` : 'Everything is big enough to tap.')
console.log(adb('logcat', '-d', '-t', '400', '-s', 'DevFlowPage:*', 'DevFlowBackground:*', 'AndroidRuntime:E', 'DevFlow:E').split('\n').filter(l => !l.startsWith('---')).slice(-12).join('\n'))
