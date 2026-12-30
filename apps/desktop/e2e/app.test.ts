/**
 * The desktop app, end to end: the real app (built with `npm run desktop:e2e:build`) on a profile of its own, talking
 * to the same fake GitHub as the extension's e2e tests, driven through WebDriver (tauri-driver + WebKitWebDriver).
 *
 * It signs in, lets the backup pull the seeded projects, opens every screen the extension's screenshot test opens,
 * and fails on anything any of the app's windows says in its console. Screenshots of the app's page (only its page)
 * go to build/desktop-e2e/.
 *
 *   npm run desktop:e2e
 */
import { expect, test } from 'vitest'
import { seed } from '../../../tests/e2e/support/seed'
import { HARMLESS, click, crashed, errors, find, github, go, handles, into, keys, mouse, run, runAsync, shot, sleep, type, until, withApp } from './harness'

withApp()

let ids: { relay: string; retry: string; doc: string; csv: string; md: string; milestone: string }

test('signs in and pulls the backup', async () => {
  const { relay, retry } = await seed(github)
  github.addRepo('web-company/shop', { files: { 'README.md': '# Shop' } })
  await into('main')
  await find('Sign in with GitHub')
  await shot('signin')
  await click('Use a token instead')
  await type('input[aria-label="GitHub token"], input[name="token"], input[type="password"]', 'ghp_fake')
  await click('Continue')
  await find('Relay', 'a')
  const read = (table: string) => runAsync<any[]>(`const done = arguments[arguments.length - 1]; const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction(arguments[0]).objectStore(arguments[0]).getAll(); q.onsuccess = () => done(q.result) }`, table)
  const docs = await read('docs'), ms = await read('milestones')
  ids = {
    relay: relay.id, retry: retry.id,
    doc: docs.find(d => d.title === 'How Relay works').id, csv: docs.find(d => d.format === 'file').id, md: docs.find(d => d.format === 'md').id,
    milestone: ms.find(m => m.title === 'Retries').id,
  }
  expect(await errors()).toEqual([])
  expect(await errors('background')).toEqual([])
}, 90_000)

test('every screen opens without an error', async () => {
  const p = `projects/${ids.relay}`
  const screens: [string, string][] = [
    ['home', 'home'], ['inbox', 'inbox'], ['projects', 'projects'], ['overview', p], ['roadmap', `${p}/roadmap`], ['milestone', `${p}/roadmap?milestone=${ids.milestone}`],
    ['tasks', `${p}/tasks`], ['task', `${p}/tasks?task=${ids.retry}`], ['handoff', `${p}/handoff`], ['notes', `${p}/notes`], ['docs', `${p}/docs`], ['doc', `${p}/docs/${ids.doc}`], ['doc-edit', `${p}/docs/${ids.doc}?edit=1`], ['doc-csv', `${p}/docs/${ids.csv}`], ['doc-md', `${p}/docs/${ids.md}`],
    ['github', `${p}/github`], ['github-pr', `${p}/github?pr=3`], ['github-issues', `${p}/github?show=issues&issue=1`], ['github-commits', `${p}/github?show=commits`], ['github-branches', `${p}/github?show=branches`], ['github-releases', `${p}/github?show=releases`], ['github-pulls', `${p}/github?show=pulls`], ['github-readme', `${p}/github?show=readme`], ['github-code', `${p}/github?show=code`], ['github-file', `${p}/github?show=code&path=README.md`], ['github-actions', `${p}/github?show=actions`], ['github-insights', `${p}/github?show=insights`], ['activity', `${p}/activity`],
    ...['', 'repositories', 'stars', 'gists', 'projects', 'organizations', 'people', 'settings'].map((t): [string, string] => [`account${t && `-${t}`}`, `github${t && `/${t}`}`]),
    ['snippets', 'snippets'], ['notifications', 'notifications'], ['approvals', 'approvals'], ['design', 'design'], ['settings', 'settings'],
    ...['workspace', 'account', 'connections', 'notifications', 'backup', 'storage', 'agents', 'statuses', 'appearance', 'data'].map((x): [string, string] => [`settings-${x}`, `settings/${x}`]), ['trash', 'trash'], ['add', 'add?url=https://github.com/octo/relay/issues/2'],
  ]
  const failed: string[] = []
  for (const [name, path] of screens) {
    await go(path)
    await shot(name)
    const crash = await crashed()
    const said = await errors()
    if (crash || said.length) failed.push(`${name} (#/${path}):\n  ${[crash, ...said].filter(Boolean).join('\n  ')}`)
    if (crash) await run('location.reload()').then(() => sleep(1500))
  }
  failed.push(...(await errors('background')).map(e => `background: ${e}`))
  expect(failed, failed.join('\n\n')).toEqual([])
}, 300_000)

test('a change is backed up to GitHub through the background window', async () => {
  const backup = [...github.repos.values()].find(r => [...r.commits.values()].some(c => c.files.has('devflow.json')))!
  expect(backup, 'the seeded backup repo').toBeTruthy()
  const has = () => Object.values(github.files(backup.name)).some(text => text.includes('Made in the desktop app'))
  expect(has()).toBe(false)
  await go('inbox')
  await type('input[placeholder^="Write down anything"]', 'Made in the desktop app\uE007')
  await until('the task in the list', () => run(`return document.body.innerText.includes('Made in the desktop app')`))
  // The page asks the background window to back up, as the extension's page asks its service worker.
  await click('Sync now')
  await until('the task in the backup repo', async () => has(), 30_000)
  await shot('after-backup')
  expect(await errors()).toEqual([])
  expect(await errors('background')).toEqual([])
}, 90_000)

test('a note is written with lists, and its tasks are put in order by hand and made', async () => {
  await go('inbox/notes')
  await until('the note editor', () => run(`const e = document.querySelector('.note-rich [aria-label="Note"]'); e?.focus(); return !!e`))
  await keys('# Desktop plan\uE007- One\uE007Two\uE007Three')
  await until('the list', () => run(`return document.querySelectorAll('.note-rich h1 ~ ul li').length === 3`))
  await click('Add note')
  await until('the note’s button', () => run(`const n = [...document.querySelectorAll('.note')].find(n => n.innerText.includes('Desktop plan')); n?.querySelector('.note-make')?.click(); return !!n?.querySelector('.note-make')`))
  const titles = () => run<string>(`return [...document.querySelectorAll('.nt-row')].map(r => (r.dataset.depth === '1' ? '-' : '') + r.querySelector('.nt-title').value).join(' ')`)
  await until('the tasks', async () => (await titles()) === 'Desktop plan -One -Two -Three')
  // Once the window stands still.
  const at = (i: number) => run<[number, number]>(`const b = document.querySelectorAll('.nt-row')[arguments[0]].querySelector('.nt-grip').getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]`, i)
  let was = ''
  await until('the window to stand still', async () => { const now = String(await at(3)), still = now === was; was = now; return still })
  const [x, y] = await at(3), [, top] = await at(1)
  await mouse([x, y], [x, y - 20], [x, top - 10])
  await until('the new order', async () => (await titles()) === 'Desktop plan -Three -One -Two')
  await shot('note-tasks')
  await click('Make 4 tasks')
  const made = await until('the tasks made', async () => {
    const all = await runAsync<any[]>(`const done = arguments[arguments.length - 1]; const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('tasks').objectStore('tasks').getAll(); q.onsuccess = () => done(q.result) }`)
    const parent = all.find(t => t.title === 'Desktop plan')
    return parent && all.filter(t => t.parentId === parent.id).sort((a, b) => a.order - b.order).map(t => t.title)
  })
  expect(made).toEqual(['Three', 'One', 'Two'])
  expect(await errors()).toEqual([])
}, 90_000)

test('the quick-capture window opens and shows the app', async () => {
  await run(`return window.__TAURI_INTERNALS__.invoke('show_quick')`)
  await sleep(2000)
  delete handles.quick
  await into('quick')
  await until('the popup header', () => run(`return document.querySelector('.p-head')`))
  await shot('quick')
  const said = await run<string[]>('return globalThis.__devflowErrors ?? []')
  expect(said.filter(e => !HARMLESS.some(r => r.test(e)))).toEqual([])
  await into('main')
}, 60_000)
