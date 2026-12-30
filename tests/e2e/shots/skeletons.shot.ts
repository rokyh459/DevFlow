import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, test } from '../support/fixtures'
import { FakeGoogle } from '../support/fakeGoogle'
import { seed } from '../support/seed'

/**
 * Not a test: every screen's skeleton beside what comes in its place, for looking at, and how far each part of it moved.
 * SHOTS=1 OUT=<dir> npx playwright test skeletons
 */
const OUT = process.env.OUT ?? 'build/test-results/skeletons'

test('skeletons', async ({ blank: page, github, extensionId, context }) => {
  test.setTimeout(900_000)
  mkdirSync(OUT, { recursive: true })
  const { signIn } = await import('../support/fixtures')
  const { relay, retry } = await seed(github)
  // Nothing answers while the gate is shut: not GitHub and not Google. The database in the browser is always quick, so its pages are drawn with it stuck, then read again.
  let open = () => {}, gate = Promise.resolve()
  const respond = github.respond.bind(github)
  github.respond = async (...a) => { await gate; return respond(...a) }
  const google = new FakeGoogle(), handle = google.handle.bind(google)
  google.handle = async r => { await gate; return handle(r) }
  await page.addInitScript(() => {
    if (!localStorage.getItem('hold-db')) return
    // The app starts (it reads its backup state first); what its pages ask for never comes.
    for (const kind of [IDBObjectStore, IDBIndex] as any[]) for (const ask of ['get', 'getAll', 'openCursor', 'openKeyCursor', 'count', 'getAllKeys', 'getAllRecords']) {
      const real = kind.prototype[ask]
      if (real) kind.prototype[ask] = function (...a: unknown[]) { const store = (this.objectStore ?? this).name; return store === 'backup' ? real.apply(this, a) : { addEventListener() {}, removeEventListener() {} } }
    }
  })
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await google.connect(context, page)
  const p = `projects/${relay.id}`
  await page.evaluate(h => { location.hash = `#/${h}` }, `${p}/github`)
  await page.waitForTimeout(2500)
  const all = (store: string) => page.evaluate(s => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result) } }), store)
  const snap = (await all('repoCache'))[0], docs = await all('docs')
  const file = (name: string) => google.files.find(f => f.name === name)!.id
  const call = google.events.find(e => e.summary.startsWith('Move'))!.id
  const gh = `${p}/github`
  const net: [string, string][] = [
    ['gh-summary', gh], ['gh-code', `${gh}?show=code`], ['gh-file', `${gh}?show=code&path=src/queue.ts`], ['gh-commits', `${gh}?show=commits`], ['gh-commit', `${gh}?show=commits&commit=${snap.commits[0].sha}`], ['gh-tags', `${gh}?show=tags`], ['gh-release', `${gh}?show=releases&release=v0.3.0`],
    ['gh-actions', `${gh}?show=actions`], ['gh-insights', `${gh}?show=insights`], ['gh-labels', `${gh}?show=labels`], ['gh-pr', `${gh}?show=pulls&pr=3`], ['gh-issue', `${gh}?show=issues&issue=1`],
    ['mail', 'google/gmail'], ['thread', 'google/gmail/inbox/t1'], ['drive', 'google/drive'], ['docs', 'google/docs'], ['g-doc', `google/docs/file/${file('Relay launch plan')}?view=plain`], ['g-sheet', `google/docs/file/${file('Delivery costs')}?view=plain`], ['g-pdf', `google/drive/file/${file('Contract Norrland AB.pdf')}`],
    ['cal-month', 'google/calendar?view=month'], ['cal-week', 'google/calendar?view=week'], ['cal-list', 'google/calendar?view=list'], ['cal-event', `google/calendar?view=month&event=${call}&cal=ana@example.com`],
  ]
  const local: [string, string][] = [
    ['home', 'home'], ['inbox', 'inbox'], ['projects', 'projects'], ['overview', p], ['roadmap', `${p}/roadmap`], ['tasks', `${p}/tasks`], ['task', `${p}/tasks?task=${retry.id}`], ['handoff', `${p}/handoff`], ['notes', `${p}/notes`], ['p-docs', `${p}/docs`], ['doc', `${p}/docs/${docs[0].id}`], ['activity', `${p}/activity`], ['snippets', 'snippets'], ['trash', 'trash'],
  ]
  const only = process.env.ONLY?.split(',')
  // Where the first two of every kind of element are: the further down, the more what is in the list decides.
  const places = () => page.evaluate(() => {
    const seen: Record<string, number> = {}, out: Record<string, string> = {}
    for (const e of document.querySelectorAll('.page *, .win *')) {
      if (e.closest('svg, .load .load .load') || !e.className || typeof e.className !== 'string' || /\bload\b/.test(e.className)) continue
      const k = e.className, n = (seen[k] = (seen[k] ?? -1) + 1)
      if (n > 1) continue
      const r = e.getBoundingClientRect()
      out[`${k}#${n}`] = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.height)}`
    }
    return out
  })
  /** Styles for a direct child (or the one after it) that miss it because the skeleton's wrapper is in between. */
  const missed = () => page.evaluate(() => {
    const out = new Set<string>()
    const walk = (rules: CSSRuleList) => { for (const r of rules) {
      if (r instanceof CSSStyleRule && /[>+~]|:(first|last|nth|only|empty|has)/.test(r.selectorText) && !/\.load|\.skel/.test(r.selectorText)) {
        const parts = r.selectorText.split('>')
        for (let i = 1; i < parts.length; i++) {
          const through = [...parts.slice(0, i), ' .load ', ...parts.slice(i)].join('>')
          try { for (const e of document.querySelectorAll(through)) if (!e.matches(r.selectorText)) { out.add(r.selectorText); break } } catch { /* a part that doesn't stand alone */ }
        }
      }
      if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules)
    } }
    for (const s of document.styleSheets) try { walk(s.cssRules) } catch { /* not ours */ }
    return [...out]
  })
  const misses = new Map<string, string>()
  const painted = () => page.evaluate(async () => { for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame) })
  const report: string[] = []
  for (const [size, width, height] of [['wide', 1280, 900], ['narrow', 420, 860]] as const) {
    await page.setViewportSize({ width, height })
    for (const [name, path, db] of [...net.map(n => [...n, false] as const), ...local.map(n => [...n, true] as const)]) {
      if (only && !only.includes(name)) continue
      gate = new Promise(ok => { open = ok })
      await page.evaluate(([h, hold]) => { for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (/win/i.test(k)) s.removeItem(k); if (hold) localStorage.setItem('hold-db', '1'); else localStorage.removeItem('hold-db'); location.hash = `#/${h}` }, [path, db] as const)
      await page.reload()
      const there = await page.locator('.skel').first().waitFor({ state: 'attached', timeout: 2500 }).then(() => true, () => false)
      await page.waitForTimeout(700)
      await painted()
      const before = await places()
      await page.screenshot({ path: `${OUT}/${name}-${size}-1.png` })
      open()
      if (db) { await page.evaluate(() => localStorage.removeItem('hold-db')); await page.reload(); await page.waitForTimeout(700) }
      await page.waitForTimeout(300)
      await expect.soft(page.locator('.skel'), name).toHaveCount(0)
      await page.waitForTimeout(700)
      await painted()
      const after = await places()
      for (const m of await missed()) misses.set(m, `${misses.get(m) ?? ''} ${name}`)
      await page.screenshot({ path: `${OUT}/${name}-${size}-2.png` })
      const moved = Object.keys(before).filter(k => after[k] && after[k] !== before[k]).map(k => `    ${k}: ${before[k]} → ${after[k]}`)
      report.push(`${name} ${size}: ${there ? '' : 'NO SKELETON '}${moved.length} of ${Object.keys(before).length} moved`, ...moved.slice(0, 12))
    }
  }
  writeFileSync(`${OUT}/report.txt`, [...report, '', 'Styles the wrapper keeps from their element:', ...[...misses].map(([s, on]) => `${s}   (${on.trim()})`)].join('\n'))
})
