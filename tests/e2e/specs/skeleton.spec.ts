import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { FakeGoogle } from '../support/fakeGoogle'
import { expect, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** A skeleton has the exact shape of what it stands in for: nothing moves when GitHub answers. With OUT=<dir> it also leaves pictures of both. */
const OUT = process.env.OUT
const PARTS = '.tab-nav a, .acc-card, .acc-card > *, .acc-pin, .acc-pin > *, .home-heat, .heat, .heat-under, .heat-stats > div, .toolbar > *, .dt-head > *, .dt-filter, .row, .row > *, .gh-main > *, .row-meta > *, .set-group, .set-row, .set-control > *, .acc-line, .acc-line > *'
const boxes = (page: Page) => page.evaluate(sel => [...document.querySelector('.page')!.querySelectorAll(sel)].map(e => {
  const r = e.getBoundingClientRect(), round = (n: number) => Math.round(n)
  return `${e.className || e.tagName} ${round(r.x)},${round(r.y)} ${round(r.width)}×${round(r.height)}`
}), PARTS)

test('skeletons of the GitHub account match what comes in, box for box', async ({ app, github }) => {
  test.setTimeout(180_000)
  const now = new Date().toISOString()
  for (const n of ['shop', 'relay', 'notes']) github.addRepo(`octo/${n}`, { files: { 'README.md': `# ${n}` } })
  const pin = (name: string, description: string) => ({ __typename: 'Repository', name, nameWithOwner: `octo/${name}`, description, url: `https://github.com/octo/${name}`, isPrivate: false, stargazerCount: 2, forkCount: 0, primaryLanguage: { name: 'Go', color: '#00ADD8' } })
  Object.assign(github.me, {
    profile: { bio: 'Builds small tools that stay out of the way, and writes about how they are made.', location: 'Lisbon, Portugal', blog: 'octo.example.com', company: '@relay' }, starred: new Set(['golang/go', 'sqlite/sqlite']), orgs: [{ login: 'relay-labs', description: 'Webhooks that arrive' }],
    boards: [{ number: 1, title: 'Relay launch', shortDescription: 'What is left before 1.0', url: 'https://github.com/users/octo/projects/1', closed: false, public: false, updatedAt: now, items: { totalCount: 12 } }],
    pins: [pin('relay', 'Delivers webhooks, and tries again when the other side is down.'), pin('dotfiles', 'A desktop.')],
    gists: [{ id: 'g1', description: 'Backoff in five lines', public: false, html_url: 'https://gist.github.com/g1', updated_at: now, files: { 'backoff.ts': { filename: 'backoff.ts', language: 'TypeScript', size: 40, content: 'x' } } }],
  })
  // GitHub answers only while the gate is open.
  let open = () => {}, gate = Promise.resolve()
  const respond = github.respond.bind(github)
  github.respond = async (...a) => { await gate; return respond(...a) }
  const hold = () => { gate = new Promise(ok => { open = ok }) }
  if (OUT) mkdirSync(OUT, { recursive: true })
  const url = app.url().split('#')[0]

  for (const [size, width, height] of [['wide', 1280, 900], ['narrow', 420, 860]] as const) {
    await app.setViewportSize({ width, height })
    for (const tab of ['', '/repositories', '/stars', '/gists', '/projects', '/organizations', '/people', '/settings']) {
      for (const visit of ['first', 'again']) {
        if (visit === 'first') await app.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('devflow-seen:')) localStorage.removeItem(k) })
        hold()
        await app.goto(`${url}#/github${tab}`)
        await app.reload()
        await app.locator('.skel').first().waitFor({ state: 'attached' })
        await app.waitForTimeout(500)
        const name = `${tab.slice(1) || 'overview'}-${size}-${visit}`
        if (OUT) await app.screenshot({ path: `${OUT}/${name}-1.png` })
        const before = await boxes(app)
        open()
        await expect(app.locator('.skel')).toHaveCount(0)
        await app.waitForTimeout(500)
        if (OUT) await app.screenshot({ path: `${OUT}/${name}-2.png` })
        if (visit === 'again') expect.soft(before, name).toEqual(await boxes(app))
      }
    }
  }
})

test('a skeleton that was seen stays a moment, then the content fades in', async ({ app, github }) => {
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const respond = github.respond.bind(github)
  github.respond = async (...a) => { await new Promise(ok => setTimeout(ok, 200)); return respond(...a) }
  await app.goto(`${app.url().split('#')[0]}#/github/repositories`)
  // Every frame: is the skeleton there, and how visible is what is in its place?
  await app.addInitScript(() => {
    const seen: { t: number; skeleton: boolean; opacity: number }[] = (window as any).frames_ = []
    const look = () => {
      const box = document.querySelector('.load:has(.dt)'), inside = box?.firstElementChild
      if (inside) seen.push({ t: performance.now(), skeleton: box!.classList.contains('skel'), opacity: Number(getComputedStyle(inside).opacity) })
      requestAnimationFrame(look)
    }
    look()
  })
  await app.reload()
  await app.getByRole('button', { name: 'More for octo/shop' }).waitFor()
  await app.waitForTimeout(600)
  const frames: { t: number; skeleton: boolean; opacity: number }[] = await app.evaluate(() => (window as any).frames_)
  const bones = frames.filter(f => f.skeleton), content = frames.filter(f => !f.skeleton)
  expect(bones[bones.length - 1].t - bones[0].t).toBeGreaterThan(350) // HOLD in ui/Ghost.tsx, less a slow frame
  expect(content[0].opacity).toBeLessThan(0.5)
  expect(content[content.length - 1].opacity).toBe(1)
  // It never comes back once the content is there.
  expect(frames.findIndex(f => !f.skeleton)).toBe(bones.length)
})

test('a page that was empty last time still loads as a skeleton, and says it is empty only once GitHub answered', async ({ app, github }) => {
  test.setTimeout(120_000)
  Object.assign(github.me, { followers: [], following: new Set() })
  const respond = github.respond.bind(github)
  let open = () => {}, gate = Promise.resolve()
  github.respond = async (...a) => { await gate; return respond(...a) }
  const url = app.url().split('#')[0]
  for (const tab of ['stars', 'gists', 'projects', 'packages', 'organizations', 'people']) {
    await app.goto(`${url}#/github/${tab}`)
    await app.locator('.page .empty').waitFor() // now it is remembered as empty
    gate = new Promise(ok => { open = ok })
    await app.reload()
    await expect(app.locator('.skel .acc-row').nth(2), tab).toBeVisible()
    await app.waitForTimeout(300)
    if (OUT) await app.screenshot({ path: `${OUT}/empty-${tab}.png` })
    await expect(app.locator('.page .empty'), tab).toHaveCount(0)
    open()
    await expect(app.locator('.page .empty'), tab).toBeVisible()
    await expect(app.locator('.skel')).toHaveCount(0)
  }
})

test('Insights and Mail load in the shape they will have', async ({ blank: app, extensionId, github, context }) => {
  test.setTimeout(120_000)
  const { relay } = await seed(github)
  const { signIn } = await import('../support/fixtures')
  await signIn(app, extensionId)
  await app.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const google = new FakeGoogle()
  await google.connect(context, app)
  let open = () => {}, gate = Promise.resolve()
  const respond = github.respond.bind(github), handle = google.handle.bind(google)
  github.respond = async (...a) => { await gate; return respond(...a) }
  google.handle = async r => { await gate; return handle(r) }
  // The first five of each: how many there are is for the answer to say.
  const places = (parts: string[]) => app.evaluate(all => all.flatMap(sel => [...document.querySelector('#root')!.querySelectorAll(sel)].slice(0, 5).map((e, i) => {
    const r = e.getBoundingClientRect()
    return `${sel} ${i}: ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)}`
  })), parts)
  const pages: [string, string, string[]][] = [
    [`projects/${relay.id}/github?show=insights`, '.insights', ['.insights-stats > *', '.insights-charts > *', '.ichart']],
    ['google/gmail', '.g-thread', ['.g-mail-list', '.g-mail-scroll', '.g-thread']],
  ]
  await app.evaluate(h => { location.hash = `#/${h}` }, `projects/${relay.id}/github`)
  await app.waitForTimeout(1500) // the repo's snapshot is in
  for (const [path, part, parts] of pages) {
    gate = new Promise(ok => { open = ok })
    await app.evaluate(h => { location.hash = `#/${h}` }, path)
    await app.reload()
    await app.locator(`.skel ${part}, ${part} .skel`).first().waitFor({ state: 'attached' })
    await app.waitForTimeout(400)
    await expect(app.locator('#snapshot')).toHaveCount(0)
    const before = await places(parts)
    open()
    await expect(app.locator('.skel')).toHaveCount(0)
    await app.waitForTimeout(500)
    const after = await places(parts)
    expect(before.length, path).toBeGreaterThan(3)
    expect(before.slice(0, after.length), path).toEqual(after)
  }
})
