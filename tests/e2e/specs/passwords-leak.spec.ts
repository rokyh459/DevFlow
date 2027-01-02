import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, extensionIdOf, launch, remove, signIn, test } from '../support/fixtures'

/** Everything a person puts in Passwords, looked for in every file the browser wrote and all that went to GitHub. */
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(join(dir, f.name)) : f.isFile() ? [join(dir, f.name)] : []))
const holding = (dir: string, text: string) => files(dir).filter(f => { try { const b = readFileSync(f); return b.includes(text) || b.includes(Buffer.from(text, 'utf16le')) } catch { return false } })

const MASTER = 'velvet otter juggles nine Qz7lamps'
const SAID = { title: 'Kq7Hushmail', user: 'kq7person', site: 'kq7site.example', password: 'Kq7-pass-One',
  next: 'Kq7-pass-Two', notes: 'kq7notes here', category: 'Kq7Category', half: 'Kq7Halftyped', own: 'Kq7Ownvalue' }

test('nothing of a password is on disk or in the backup in the clear', async ({ github }) => {
  test.setTimeout(90_000)
  const dir = mkdtempSync(join(tmpdir(), 'dfp-')), profile = join(dir, 'profile')
  mkdirSync(profile)
  let context = await launch(profile)
  try {
    let page = await context.newPage()
    const id = await extensionIdOf(context), url = `chrome-extension://${id}/index.html`
    await signIn(page, id)
    // Leaving with something typed asks first.
    page.on('dialog', d => void d.accept())
    // The search does find what is kept in the clear.
    await page.evaluate(() => chrome.storage.local.set({ canary: 'Kq7Canary' }))
    await expect.poll(() => holding(profile, 'Kq7Canary').length).toBeGreaterThan(0)

    await page.goto(`${url}#/passwords`)
    await page.getByRole('button', { name: 'Set a master password' }).click()
    await page.getByLabel('New master password').fill(MASTER)
    await page.getByLabel('The same again').fill(MASTER)
    await page.getByRole('button', { name: 'Next' }).click()
    const spans = page.getByLabel('Recovery key', { exact: true }).locator('span')
    await expect(spans).toHaveCount(8)
    const parts = await spans.allTextContents()
    await page.getByLabel('Its last 2 groups').fill(parts.slice(-2).join(''))
    await page.getByText('I keep it somewhere safe').click()
    await page.getByRole('button', { name: 'Start' }).click()

    const form = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Save' }) })
    await page.getByRole('button', { name: 'Add a password' }).click()
    await form.getByLabel('Name', { exact: true }).fill(SAID.title)
    await form.getByLabel('Username or email').fill(SAID.user)
    await form.getByLabel('Password', { exact: true }).fill(SAID.password)
    await form.getByRole('button', { name: 'Show password' }).first().click()
    await form.getByLabel('Website').fill(`https://${SAID.site}/login`)
    await form.getByLabel('Notes').fill(SAID.notes)
    await form.getByRole('button', { name: 'Add a field' }).click()
    await page.getByRole('menuitem', { name: 'Hidden' }).click()
    await form.getByLabel('Name of the field').fill('PIN')
    await form.getByLabel('PIN', { exact: true }).fill(SAID.own)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)

    // Found by the search, opened, changed, and reloaded with its details and a half-typed form open.
    await page.getByLabel('Find a password').fill(SAID.title)
    await page.getByRole('button', { name: SAID.title, exact: true }).click()
    await page.getByRole('dialog', { name: SAID.title }).getByRole('button', { name: 'Edit' }).click()
    await form.getByLabel('Password', { exact: true }).fill(SAID.next)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
    await page.goto(`${url}#/settings/passwords`)
    await page.getByRole('button', { name: 'Add a category' }).click()
    await page.getByRole('dialog', { name: 'New category' }).getByLabel('Name', { exact: true }).fill(SAID.category)
    await page.getByRole('dialog', { name: 'New category' }).getByRole('button', { name: 'Save' }).click()
    await page.goto(`${url}#/passwords`)
    await page.getByRole('button', { name: SAID.title, exact: true }).click()
    await page.getByRole('button', { name: 'Show the password' }).click()
    await page.locator('.page').getByRole('button', { name: 'Add' }).click()
    await form.getByLabel('Name', { exact: true }).fill(SAID.half)
    await form.getByLabel('Password', { exact: true }).fill(`${SAID.half}-secret`)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Passwords is locked' })).toBeVisible()
    await page.getByLabel('Master password').fill(MASTER)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await page.getByRole('button', { name: `Copy the password of ${SAID.title}` }).click()
    await page.getByRole('button', { name: 'Sync now' }).first().click()
    await expect.poll(() => [...github.repos.values()].some(r => r.commits.size > 1), { timeout: 20_000 }).toBe(true)
    await page.goto('about:blank')
    await context.close()

    const sent = join(dir, 'sent')
    mkdirSync(sent)
    writeFileSync(join(sent, 'blobs'), Buffer.concat([...github.blobs.values()]))
    writeFileSync(join(sent, 'messages'), [...github.repos.values()].flatMap(r => [...r.commits.values()].map(c => c.message)).join('\n'))
    expect(holding(sent, 'versions').length).toBeGreaterThan(0)
    for (const text of [...Object.values(SAID), MASTER, parts.join('-'), parts.join('')]) expect(holding(dir, text), text).toEqual([])

    // And it is all still there for who has the password.
    context = await launch(profile); page = await context.newPage()
    await page.goto(url)
    await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Passwords', { exact: true }).click()
    await page.getByLabel('Master password').fill(MASTER)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByRole('button', { name: SAID.title, exact: true })).toBeVisible()
  } finally { await context.close().catch(() => {}); await remove(dir) }
})
