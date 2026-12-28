import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect } from './fixtures'
import { shot, test } from './local'

/** Docs that listen to a file or folder on this computer, with the real helper and real files. */
test.beforeEach(({ page }) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click())

const bar = (page: Page) => page.locator('.source-bar')
/** Opens the picker and takes something by its whole path. */
const add = async (page: Page, path: string, name: string) => {
  await page.getByRole('button', { name: 'Listen to files and folders' }).first().click()
  const picker = page.getByRole('dialog', { name: 'From this computer' })
  await picker.getByLabel('File or folder', { exact: true }).fill(path)
  await picker.getByRole('button', { name: `Add ${name}` }).click()
  await expect(picker).toHaveCount(0)
}
const fromMenu = async (page: Page, menu: string, item: string) => {
  await page.getByRole('button', { name: menu }).first().click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('a file: a change is applied, the next one declined, the one after asked about again, until it stops listening', async ({ page, home }) => {
  const file = join(home, 'code/shop/plan.md')
  writeFileSync(file, '# Plan\n\nOpen in May.\n')
  await add(page, file, 'plan.md')
  await page.getByRole('cell', { name: 'Open plan' }).click()
  await expect(page.getByText('Open in May.')).toBeVisible()
  await expect(bar(page)).toHaveCount(0)

  writeFileSync(file, '# Plan\n\nOpen in June.\n')
  await expect(bar(page)).toContainText('Changed on this computer', { timeout: 20_000 })
  await shot(page, 'doc-bar')
  await bar(page).getByRole('button', { name: 'Review' }).click()
  const review = page.getByRole('dialog', { name: 'Changes to “plan”' })
  await expect(review.locator('.diff')).toContainText('Open in June.')
  await shot(page, 'review-one')
  await review.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(review).toHaveCount(0)
  await expect(page.getByText('Open in June.')).toBeVisible()
  await expect(bar(page)).toHaveCount(0)

  writeFileSync(file, '# Plan\n\nOpen in July.\n')
  await bar(page).getByRole('button', { name: 'Decline' }).click({ timeout: 20_000 })
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByText('Open in June.')).toBeVisible()
  expect(readFileSync(file, 'utf8')).toContain('July')

  writeFileSync(file, '# Plan\n\nOpen in August.\n')
  await bar(page).getByRole('button', { name: 'Apply' }).click({ timeout: 20_000 })
  await expect(page.getByText('Open in August.')).toBeVisible()

  await fromMenu(page, 'Doc actions', 'Source…')
  const details = page.getByRole('dialog', { name: 'Source of “plan”' })
  await expect(details).toContainText(file)
  await expect(details).toContainText('In step')
  await shot(page, 'details')
  await details.getByRole('button', { name: 'Stop listening' }).click()
  await expect(details).toHaveCount(0)
  writeFileSync(file, '# Plan\n\nOpen in September.\n')
  await page.waitForTimeout(7_000)
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByText('Open in August.')).toBeVisible()
})

test('a folder: every file in it is covered, each decided by itself or all at once', async ({ page, home }) => {
  const at = join(home, 'code/shop/notes'), put = (name: string, text: string) => writeFileSync(join(at, name), text)
  mkdirSync(join(at, 'deep'), { recursive: true })
  put('a.md', 'one\n'); put('b.md', 'two\n'); put('deep/c.md', 'three\n')
  await add(page, at, 'notes')
  await expect(page.getByRole('navigation', { name: 'Folder', exact: true })).toContainText('notes')
  await expect(page.locator('.folder-tile', { hasText: 'deep' })).toBeVisible()
  await expect(bar(page)).toHaveCount(0)

  put('a.md', 'one, changed\n'); put('new.md', 'four\n'); rmSync(join(at, 'b.md'))
  await expect(bar(page)).toContainText('3 files changed', { timeout: 20_000 })
  await expect(page.getByRole('row', { name: /Open a / }).locator('.pill')).toHaveText('Changed')
  await shot(page, 'folder-bar')
  await bar(page).getByRole('button', { name: 'Review' }).click()
  const review = page.getByRole('dialog', { name: 'Changes to “notes”' })
  await expect(review.getByRole('navigation').getByRole('button')).toHaveCount(3)
  await shot(page, 'review-many')
  await review.getByRole('button', { name: /^b\.md/ }).click()
  await review.getByRole('button', { name: 'Decline', exact: true }).click()
  await expect(review.getByRole('navigation').getByRole('button')).toHaveCount(2)
  await review.getByRole('button', { name: 'Apply all 2' }).click()
  await expect(review).toHaveCount(0)
  await expect(page.locator('.dt')).toContainText('new')
  await expect(page.locator('.dt')).toContainText('b')
  await expect(bar(page)).toHaveCount(0)

  // The folder is gone: it says so, and nothing in DevFlow is taken away.
  rmSync(at, { recursive: true })
  await expect(bar(page).getByRole('button', { name: 'Choose where it is' })).toBeVisible({ timeout: 20_000 })
  await shot(page, 'folder-gone')
  await expect(page.locator('.dt')).toContainText('new')
})

test('several files and folders are chosen from folder after folder, and the list grows with the window', async ({ page, home }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  const at = join(home, 'code/shop')
  for (const dir of ['docs/deep', 'notes']) mkdirSync(join(at, dir), { recursive: true })
  for (const name of ['a.md', 'b.md', 'c.md', 'd.md', 'docs/one.md', 'docs/two.md', 'notes/n.md', ...Array.from({ length: 30 }, (_, i) => `more-${i}.md`)]) writeFileSync(join(at, name), `${name}\n`)
  await page.getByRole('button', { name: 'Listen to files and folders' }).first().click()
  const picker = page.getByRole('dialog', { name: 'From this computer' }), box = picker.getByLabel('File or folder', { exact: true })
  const tray = picker.getByRole('region', { name: 'Chosen' }), tick = (name: string) => picker.getByRole('checkbox', { name: `Choose ${name}`, exact: true })
  // Enter counts at once, also while nothing is listed yet.
  await box.fill(at); await page.keyboard.press('Enter')
  await picker.getByRole('button', { name: 'a.md', exact: true }).click()
  await picker.getByRole('button', { name: 'c.md', exact: true }).click({ modifiers: ['Shift'] })
  await expect(tray).toContainText('3 chosen')
  await tick('b.md').click()
  await expect(tick('b.md')).not.toBeChecked()
  await tick('notes').click()
  await picker.getByRole('button', { name: 'docs', exact: true }).click()
  await tick('one.md').click()
  await expect(tray).toContainText('4 chosen')
  await expect(picker.getByRole('button', { name: 'Add 3 files and 1 folder' })).toBeEnabled()
  await shot(page, 'picker-many')

  // Its folder takes the place of what was chosen in it.
  await picker.getByRole('button', { name: 'Up one folder' }).click()
  await tick('docs').click()
  await expect(tray.getByRole('listitem')).toHaveText(['a.md', 'c.md', 'notes', 'docs'])
  await picker.getByRole('button', { name: 'docs', exact: true }).click()
  await expect(tick('two.md')).toBeChecked(); await expect(tick('two.md')).toBeDisabled()
  await picker.getByRole('button', { name: 'Up one folder' }).click()
  await tray.getByRole('button', { name: 'Leave out c.md' }).click()

  // A taller window shows more of the list, a lower one still has its buttons.
  const list = picker.locator('.folder-list'), high = async () => (await list.boundingBox())!.height, before = await high()
  const edge = async (dy: number) => {
    const b = (await picker.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + b.height + dy, { steps: 4 }); await page.mouse.up()
  }
  await edge(-120)
  await expect.poll(high).toBeLessThan(before - 80)
  await edge(180)
  await expect.poll(high).toBeGreaterThan(before + 20)
  await shot(page, 'picker-tall')
  await picker.getByRole('button', { name: 'Add 1 file and 2 folders' }).click()
  await expect(picker).toHaveCount(0)
  await expect(page.locator('.folder-tile')).toHaveCount(2)
  await expect(page.locator('.dt')).toContainText('a')
  await expect(page.getByText('Added 1 file and 2 folders from this computer')).toBeVisible()
  writeFileSync(join(at, 'docs/two.md'), 'changed\n')
  await expect(page.locator('.folder-tile', { hasText: 'docs' })).toContainText('1 change', { timeout: 20_000 })
})

test('how often it looks is chosen: only when asked, it waits for Check now', async ({ page, home }) => {
  const at = join(home, 'code/shop/notes'), file = join(at, 'a.md')
  mkdirSync(at); writeFileSync(file, 'one\n')
  await add(page, at, 'notes')
  await page.getByRole('cell', { name: 'Open a', exact: true }).click()
  await fromMenu(page, 'Doc actions', 'Source…')
  const own = page.getByRole('dialog', { name: 'Source of “a”' })
  await expect(own).toContainText('Every 5 seconds. Set on the folder.')
  await own.getByRole('button', { name: 'Done' }).click()
  const tile = page.locator('.folder-tile', { hasText: 'notes' })
  await page.evaluate(() => { location.hash = location.hash.replace(/\/docs\b.*/, '/docs') })
  await fromMenu(page, 'More for notes', 'Source…')
  const details = page.getByRole('dialog', { name: 'Source of “notes”' })
  await details.getByRole('combobox', { name: 'How often to check' }).click()
  await page.getByRole('option', { name: 'Only when I ask' }).click()
  await expect(details.getByRole('combobox', { name: 'How often to check' })).toContainText('Only when I ask')
  await shot(page, 'details-every')
  writeFileSync(file, 'two\n')
  await page.waitForTimeout(7_000)
  await expect(details).toContainText('In step')
  await details.getByRole('button', { name: 'Check now' }).click()
  await expect(details).toContainText('1 change to decide about')
  await expect(tile).toContainText('1 change')

  // Kept after a reload, which doesn't look by itself either.
  await page.reload()
  await fromMenu(page, 'More for notes', 'Source…')
  await expect(details).toContainText('Not checked yet')
  await expect(details.getByRole('combobox', { name: 'How often to check' })).toContainText('Only when I ask')
})

test('both sides changed the same line: the person chooses, and both end up the same', async ({ page, home }) => {
  const at = join(home, 'code/shop/notes'), file = join(at, 'todo.md')
  mkdirSync(at); writeFileSync(file, 'top\n\nmiddle\n\nend\n')
  await add(page, file, 'todo.md')
  await page.getByRole('cell', { name: 'Open todo' }).click()
  await page.getByText('middle').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' of DevFlow')
  writeFileSync(file, 'top\n\nfrom the computer\n\nend\n')
  await expect(bar(page)).toContainText('Changed on this computer and in DevFlow', { timeout: 20_000 })
  await bar(page).getByRole('button', { name: 'Review' }).click()
  const review = page.getByRole('dialog', { name: /^Changes to “todo/ }), yes = review.getByRole('button', { name: 'Apply to both' })
  await expect(yes).toBeDisabled()
  await shot(page, 'review-both')
  await review.getByRole('button', { name: 'Both', exact: true }).click()
  await yes.click()
  await expect(review).toHaveCount(0)
  await expect.poll(() => readFileSync(file, 'utf8')).toBe('top\n\nfrom the computer\nmiddle of DevFlow\n\nend\n')
  await expect(page.getByText('from the computer')).toBeVisible()
})
