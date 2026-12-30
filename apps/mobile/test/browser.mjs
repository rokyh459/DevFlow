/**
 * The phone's pages in Chromium at a phone's size, with a stand-in for Android: every screen in seconds, without an APK.
 * Needs github.ts running, and the pages served:
 *   VITE_GITHUB_API=http://127.0.0.1:4599 VITE_GITHUB_WEB=http://127.0.0.1:4599 VITE_GITHUB_CLIENT_ID=e2e npx vite --config apps/mobile/vite.config.ts --port 4600
 *   node apps/mobile/test/browser.mjs <folder> [width] [light|dark] [looks|looks-home|looks-routine|looks-rest|looks-phone|looks-google|moves]
 * `moves` checks Back and what stays open instead of taking pictures. `looks` reports what is wider than the screen, small to tap, cut off, or logged as an error.
 */
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [, , out, width = '390', theme = 'light', part = 'looks'] = process.argv
mkdirSync(out, { recursive: true })
/** Bridge.kt in the page: storage in localStorage, told to the other web view; the rest answers with something plausible. */
function android() {
  const KEY = 'fake-android:', port = { onmessage: null }, area = a => JSON.parse(localStorage.getItem(KEY + a) ?? '{}')
  const tell = m => setTimeout(() => port.onmessage?.({ data: JSON.stringify(m) }))
  const others = new BroadcastChannel('fake-android')
  others.onmessage = e => tell(e.data)
  const event = (name, data) => { const m = { event: name, data }; tell(m); others.postMessage(m) }
  const change = (a, items) => {
    const map = area(a), changes = {}
    for (const [k, v] of Object.entries(items)) { if ((map[k] ?? null) === v) continue; changes[k] = { ...(k in map ? { oldValue: map[k] } : {}), ...(v === null ? {} : { newValue: v }) }; if (v === null) delete map[k]; else map[k] = v }
    localStorage.setItem(KEY + a, JSON.stringify(map))
    if (Object.keys(changes).length) event('storage-changed', { area: a, changes })
  }
  const answers = {
    storage_get: ({ area: a, keys }) => { const m = area(a); return Object.fromEntries((keys ?? Object.keys(m)).filter(k => k in m).map(k => [k, m[k]])) },
    storage_set: ({ area: a, items }) => change(a, items),
    storage_remove: ({ area: a, keys }) => change(a, Object.fromEntries(keys.map(k => [k, null]))),
    storage_clear: ({ area: a }) => change(a, Object.fromEntries(Object.keys(area(a)).map(k => [k, null]))),
    phone_state: () => ({ notifications: true, background: false, maker: 'xiaomi', checks: JSON.parse(localStorage.getItem(KEY + 'checks') ?? '{"on":true,"every":15,"keep":false,"wifi":false}') }),
    phone_checks: ({ checks }) => { localStorage.setItem(KEY + 'checks', JSON.stringify(checks)); return checks },
    google_token: ({ scopes, refused }) => ({ token: refused.includes('fake-1') ? 'fake-2' : 'fake-1', scopes }),
    reminders_rung: () => [],
    background_up: () => { setTimeout(() => tell({ event: 'run', data: { run: 1, why: 'open' } })) },
  }
  port.postMessage = text => { const { id, command, args } = JSON.parse(text); tell({ id, result: answers[command]?.(args) ?? null }) }
  window.DevFlowNative = port
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const context = await browser.newContext({ viewport: { width: Number(width), height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: theme, locale: 'en-US' })
await context.addInitScript(android)
context.setDefaultTimeout(8_000)
const page = await context.newPage(), problems = []
for (const p of ['pageerror', 'console']) page.on(p, e => { const text = p === 'console' ? (e.type() === 'error' ? e.text() : '') : e.message; if (text) problems.push(`log: ${text.slice(0, 200)}`) })
const at = 'http://127.0.0.1:4600'
await page.goto(`${at}/index.html`)
await page.waitForTimeout(500); await page.screenshot({ path: `${out}/00-start.png` })
await page.locator('.signin, .phone-tabs').first().waitFor({ timeout: 40_000 })
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
await page.waitForTimeout(600); await shot('00-sign-in')
await page.evaluate(() => chrome.storage.local.set({ devflow_auth: { token: 'ghp_fake', login: 'octo', name: null, avatarUrl: null, method: 'token' } }))
// Nothing has come in yet: the skeletons, whole.
await page.locator('.load.skel').first().waitFor(); await page.setViewportSize({ width: Number(width), height: 2200 }); await page.waitForTimeout(900); await shot('00-loading'); for (const [n, h] of [['routine', 'routine'], ['progress', 'home?view=progress'], ['month', 'routine?view=month']]) { await page.evaluate(h => { location.hash = `#/${h}` }, h); await page.waitForTimeout(700); await shot(`00-loading-${n}`) }; await page.evaluate(() => { location.hash = '#/home' }); await page.setViewportSize({ width: Number(width), height: 844 })
const background = await context.newPage()
await background.goto(`${at}/background.html`)
await page.locator('.phone-tabs').waitFor()
await page.locator('.phone-facts').first().waitFor({ timeout: 40_000 })
await page.waitForTimeout(2500)

async function look(name) {
  await page.waitForTimeout(500)
  await shot(name)
  const found = await page.evaluate(() => {
    const out = [], name = e => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')} “${(e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40)}”`
    const top = [...document.querySelectorAll('.win, dialog[open]')].pop() ?? document
    for (const e of top.querySelectorAll('a, button, input, textarea, [role=switch], [role=checkbox], summary')) {
      const b = e.getBoundingClientRect(), reach = ['::before', '::after'].map(p => getComputedStyle(e, p)).filter(p => p.content !== 'none' && p.position === 'absolute').map(p => -Math.min(0, parseFloat(p.top) || 0, parseFloat(p.left) || 0))
      if (!b.width || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || b.bottom < 0 || e.closest('.visually-hidden')) continue
      if (e.matches('.stretched') || e.closest('.row, .card')?.querySelector('.stretched') === e) continue
      const more = 2 * Math.max(0, ...reach)
      const label = e.closest('label')?.getBoundingClientRect()
      const h = Math.max(b.height + more, label?.height ?? 0), w = Math.max(b.width + more, label?.width ?? 0)
      if ((h < 39.5 || w < 32) && !e.closest('p, .markdown')) out.push(`small ${Math.round(w)}×${Math.round(h)}: ${name(e)}`)
    }
    for (const e of top.querySelectorAll('*')) {
      const b = e.getBoundingClientRect()
      if (b.width && (b.right > innerWidth + 1 || b.left < -1) && !e.closest('[class*=scroll], .segmented, .visually-hidden, svg') && e.checkVisibility()) { out.push(`wider than the screen: ${name(e)}`); break }
    }
    return [...new Set(out)]
  })
  problems.push(...found.map(f => `${name}: ${f}`))
}
const go = async (name, hash) => { await page.evaluate(h => { location.hash = `#/${h}`; document.getElementById('main')?.scrollTo(0, 0) }, hash); await page.waitForTimeout(700); await look(name) }
/** The page again from further down. */
const down = async name => { await page.evaluate(() => { const s = [...([...document.querySelectorAll('.win')].pop() ?? document).querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.clientHeight - a.clientHeight)[0]; s?.scrollBy(0, s.clientHeight * 0.85) }); await look(name) }

// Each part alone too, so they can run side by side: looks-home, looks-routine, looks-rest.
const looks = p => part === 'looks' || part === `looks-${p}`
if (looks('home')) {
await go('01-overview', 'home')
await page.setViewportSize({ width: Number(width), height: 4200 }); await page.waitForTimeout(500); await shot('05-overview-whole'); await page.setViewportSize({ width: Number(width), height: 844 })
// A finger lands beside the circle: it is still the circle, not the task under it.
const near = await page.locator('.home-list .check').first().evaluate(e => { e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [[-9, 9], [9, -9], [b.width + 8, 9], [9, b.height + 9]].every(([x, y]) => e.contains(document.elementFromPoint(b.left + x, b.top + y))) })
if (!near) problems.push('A tap beside a task’s circle misses it.')
await page.evaluate(() => { location.hash = '#/settings' }); await page.waitForTimeout(400); await go('01-overview', 'home'); await down('02-overview-2'); await down('03-overview-3'); await down('04-overview-4')
await go('06-github', 'home?view=github'); await go('07-progress', 'home?view=progress'); await page.setViewportSize({ width: Number(width), height: 2800 }); await page.waitForTimeout(500); await shot('08-progress-whole'); await page.setViewportSize({ width: Number(width), height: 844 })
}
if (looks('routine')) {
await go('10-routine', 'routine'); await down('11-routine-2'); await down('12-routine-3')
await go('13-week', 'routine?view=week'); await go('14-month', 'routine?view=month')
await page.locator('.cal-grid [data-today] + button').tap(); await look('14-month-day')
await page.getByRole('button', { name: 'The month after' }).tap(); await look('14-month-next')
await go('15-routine', 'routine'); await page.getByRole('button', { name: 'Plan', exact: true }).tap(); await look('16-plan'); await down('17-plan-2'); await page.getByRole('button', { name: 'Habits', exact: true }).tap()
await page.locator('.habit-row [aria-label^="Actions for"]').first().tap(); await look('18-habit-menu'); await page.keyboard.press('Escape')
await page.locator('.habit-row .row-open').first().tap(); await look('19-habit-history')
await page.keyboard.press('Escape'); await page.waitForTimeout(400)
const run = await page.locator('.routine-card a[href*="routine/run/"]').first().getAttribute('href').catch(() => null)
if (run) await go('20-run', run.slice(2))
}
if (looks('rest')) {
await go('30-projects', 'projects'); await page.locator('a.row-open').first().tap(); await page.waitForTimeout(600); await look('31-project'); await down('32-project-2')
await page.locator('.rows button.row-open').first().tap(); await page.waitForTimeout(700); await look('33-task'); await down('34-task-2'); await down('35-task-3')
await page.keyboard.press('Escape'); await page.waitForTimeout(400)
await go('36-home', 'home'); await page.locator('.phone-facts button').nth(1).tap().catch(() => {}); await look('37-stat-list'); await page.keyboard.press('Escape'); await page.waitForTimeout(300)
await page.locator('.page-head button').first().tap(); await look('38-workspaces'); await page.keyboard.press('Escape')
await page.evaluate(async at => {
  const { shared } = await import(`${at}/packages/core/src/database/shared.ts`), ago = m => new Date(Date.now() - m * 60_000).toISOString(), ws = (await shared.workspaces?.toArray?.())?.[0]?.id ?? 'default'
  const n = (id, kind, title, body, m, read, route) => ({ id, kind, source: kind.split('.')[0] === 'app' ? 'app' : 'github', title, body, at: ago(m), read, route, workspaceIds: [ws], projectId: null })
  await shared.notifications.bulkPut([n('a', 'app.routine', 'Go for a walk', '6:20 PM', 4, 0, 'routine'), n('b', 'app.task_overdue', 'Restore one to prove it works', '4 days late', 90, 0, 'projects'), n('c', 'github.review', 'Your review was asked for on a pull request with a long title', 'Relay #4', 1700, 1)])
}, `/@fs${process.cwd()}`)
await go('40-notifications', 'notifications')
// The forms: skipping a habit, and a question.
await go('41-routine', 'routine'); await page.locator('.habit-row [aria-label^="Actions for"]').first().tap(); await page.getByRole('menuitem', { name: 'Skip…' }).tap(); await look('42-skip'); await page.locator('.win [aria-label="Close"]').last().tap(); await page.waitForTimeout(400)
await go('43-account', 'settings/account'); await page.getByRole('button', { name: 'Sign out' }).tap(); await look('44-question'); await page.keyboard.press('Escape'); await page.waitForTimeout(400)
await go('50-settings', 'settings'); for (const [i, s] of ['phone', 'account', 'notifications', 'backup', 'appearance'].entries()) { await go(`5${i + 1}-${s}`, `settings/${s}`); if (s === 'notifications' || s === 'backup') await down(`5${i + 1}-${s}-2`) }
await go('60-on-the-computer', 'github')
}
const same_ = (what, a, b) => { if (a !== b) problems.push(`Not so: ${what} (${a})`) }
if (looks('phone')) {
// What is chosen for the background reaches Android, and is still there when the page is opened again.
const chosen = () => page.evaluate(() => JSON.parse(localStorage.getItem('fake-android:checks') ?? 'null')), same = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`Not so: ${what} (${JSON.stringify(a)})`) }
const folded = title => page.locator('.set-title', { hasText: title }).evaluate(e => !!e.closest('[inert]') && e.closest('[inert]').getBoundingClientRect().height < 1)
await go('70-phone', 'settings/phone')
await page.getByRole('button', { name: /How often/ }).or(page.getByRole('combobox', { name: /How often/ })).first().tap(); await look('71-how-often'); await page.getByRole('option', { name: 'Every 3 hours' }).tap()
await page.locator('.switch').filter({ has: page.getByRole('switch', { name: 'Only on Wi-Fi' }) }).tap(); await page.waitForTimeout(300)
same('every 3 hours, on Wi-Fi', await chosen(), { on: true, every: 180, keep: false, wifi: true })
await page.locator('.switch').filter({ has: page.getByRole('switch', { name: 'Keep running' }) }).tap(); await look('72-keep-running')
same('keeps running', (await chosen()).keep, true); same('how often is put away', await folded('How often'), true)
await page.locator('.switch').filter({ has: page.getByRole('switch', { name: 'Run in the background' }) }).tap(); await look('73-background-off')
same('the background is off', (await chosen()).on, false); same('its choices are put away', await folded('Only on Wi-Fi'), true)
await go('74-home', 'home'); same('Overview doesn’t ask for the background', await page.getByText('Let DevFlow work in the background').count(), 0)
await go('75-phone-again', 'settings/phone'); same('it is still off', await page.getByRole('switch', { name: 'Run in the background' }).isChecked(), false)
}
if (looks('phone')) { await go('76-google-not-set-up', 'settings/connections'); same_('without a client the page says so', await page.getByText('Google isn’t set up in this app yet').count(), process.env.VITE_GOOGLE_ANDROID_CLIENT_ID ? 0 : 1) }
if (part === 'looks-google') {
// The pages have to be served with VITE_GOOGLE_ANDROID_CLIENT_ID=e2e. Google is played here; the first token is refused once, as one it took back.
const asked = [], soon = new Date(Date.now() + 40 * 60_000).toISOString(), later = new Date(Date.now() + 70 * 60_000).toISOString()
await context.route(/googleapis\.com/, route => {
  const url = new URL(route.request().url()), token = route.request().headers().authorization ?? ''
  asked.push(`${token} ${url.pathname}`)
  const json = (body, status = 200) => route.fulfill({ status, json: body, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
  if (url.pathname.endsWith('/userinfo')) return json({ email: 'ana@example.com', name: 'Ana Pavlova' })
  if (token === 'Bearer fake-1') return json({ error: { message: 'Invalid Credentials' } }, 401)
  const event = { id: 'e1', summary: 'Design review with the whole team', status: 'confirmed', start: { dateTime: soon }, end: { dateTime: later }, organizer: { email: 'bo@example.com' }, attendees: [{ email: 'ana@example.com', self: true, responseStatus: 'accepted' }, { email: 'bo@example.com' }], hangoutLink: 'https://meet.google.com/abc' }
  if (url.pathname.endsWith('/calendarList')) return json({ items: [{ id: 'primary', summary: 'Ana', primary: true, selected: true, accessRole: 'owner', backgroundColor: '#3366cc' }] })
  if (/\/events$/.test(url.pathname)) return json({ items: [event] })
  if (/\/events\/e1$/.test(url.pathname)) return json(event)
  return json({})
})
await go('80-google', 'settings/connections')
await page.locator('.set-row', { hasText: 'Google Calendar' }).getByRole('button', { name: 'Connect' }).tap()
await page.locator('.set-on').first().waitFor().catch(() => problems.push('Not so: Calendar connects'))
await look('81-google-connected')
await go('82-home', 'home'); await page.waitForTimeout(1500); await page.getByText('Design review with the whole team').first().waitFor().catch(() => problems.push('Not so: an event is in Overview'))
await look('82-home-event')
same_('a refused token is replaced', asked.some(a => a.startsWith('Bearer fake-2')), true)
await page.getByRole('button', { name: 'Open Design review with the whole team' }).or(page.getByRole('link', { name: 'Open Design review with the whole team' })).first().tap(); await page.locator('.win .g-event-title', { hasText: 'Design review' }).waitFor().catch(() => problems.push('Not so: an event opens')); await look('83-event')
same_('an event is only to read', await page.locator('.win').getByRole('button', { name: /^(Edit|Delete|Download)$/ }).count(), 0)
await page.keyboard.press('Escape'); await page.waitForTimeout(400)
await go('84-mail-elsewhere', 'google/gmail?mail=abc'); await go('85-notifications', 'settings/notifications'); await page.getByRole('heading', { name: 'Google' }).scrollIntoViewIfNeeded().catch(() => problems.push('Not so: Google is in the notification settings')); await look('86-notifications-google')
}
if (part === 'moves') {
// Another page puts away what was open, Back closes what lies on top, and what was closed stays closed.
const open = () => page.locator('.win:not([data-minimized])').count(), back = async () => { const did = await page.evaluate(() => window.devflowBack()); if (!did) await page.goBack(); await page.waitForTimeout(700) }
const expect = async (what, ok) => { if (!await ok()) problems.push(`Not so: ${what}`) }
const to = async hash => { await page.evaluate(h => { location.hash = `#/${h}` }, hash); await page.waitForTimeout(900) }
const at_ = hash => async () => new URL(page.url()).hash === `#/${hash}` && !await open()
await to('routine?view=month'); { const day = page.locator('.cal-grid button:not([data-out])').first(); await day.tap(); await expect('a day tapped in the month shows its list', async () => await day.getAttribute('aria-current') === 'date' && await page.locator('.cal-list').count() === 1) }
{ const name = () => page.locator('.hero-slim .dropdown-trigger').innerText(), was = await name(); await page.evaluate(() => { const el = document.querySelector('.cal-days'), at = (type, x) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 }); el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] })) }; at('touchstart', 300); at('touchmove', 240); at('touchmove', 180); at('touchend', 180) }); await page.waitForTimeout(500); await expect('a swipe turns the month', async () => await name() !== was) }
await to('routine'); await page.locator('.habit-row .row-open').first().tap(); await page.waitForTimeout(600); await expect('a habit’s history opens', async () => await open() === 1)
await to('notifications'); await expect('it closes with its page', at_('notifications'))
await to('home'); await page.locator('.home-list [data-testid="task-row"] .row-open').first().tap(); await page.waitForTimeout(700); await expect('a task opens', async () => await open() === 1)
await back(); await expect('Back closes the task', at_('home')); await back(); await expect('Back again leaves the page', at_('notifications'))
await to('home'); await page.locator('.home-list [data-testid="task-row"] .row-open').first().tap(); await page.waitForTimeout(700)
await page.locator('.win [aria-label="Close"]').last().tap(); await page.waitForTimeout(700); await expect('× closes the task', at_('home')); await back(); await expect('Back doesn’t bring it back', at_('notifications'))
await to('routine'); await page.locator('.habit-row [aria-label^="Actions for"]').first().tap(); await page.waitForTimeout(400); await back(); await expect('Back closes a menu', async () => !await page.getByRole('menuitem').count() && page.url().endsWith('#/routine'))
}
console.log([...new Set(problems)].join('\n') || 'Nothing found.')
await browser.close()
