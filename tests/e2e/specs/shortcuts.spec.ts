import { test, expect as expectSoon } from '../support/fixtures'
import type { Page } from '@playwright/test'

// A computer busy with other things takes longer than the usual five seconds to save, or to open the app again.
const expect = expectSoon.configure({ timeout: 15_000 })

const go = async (page: Page, hash: string) => {
  await page.evaluate(h => { location.hash = h }, hash)
  // A window over the page: keys pressed before it is there would open theirs under it.
  if (hash.startsWith('#/settings')) await expect(page.locator('.set-window .set-section')).toBeVisible()
}
const title = (page: Page) => page.getByRole('heading', { level: 1 }).first()
/** A window by its name, in front of whatever is open. */
const win = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name })
const chord = async (page: Page, ...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
const setKeys = async (page: Page, label: string, now: string | null, ...keys: string[]) => {
  await page.getByRole('button', { name: now ? `Change ${now} for “${label}”` : `Set a shortcut for “${label}”` }).click()
  await chord(page, ...keys)
}
const row = (page: Page, id: string) => page.locator(`.sc-row[data-command="${id}"]`)

test('anything can be made from any page, and pages opened, by two keys', async ({ app }) => {
  for (const from of ['#/settings/data', '#/routine', '#/activity']) {
    await go(app, from)
    await chord(app, 'c', 'n')
    await expect(win(app, 'New note')).toBeVisible()
    await app.keyboard.press('Escape')
    await expect(win(app, 'New note')).toBeHidden()
  }
  await chord(app, 'c', 'p')
  await expect(win(app, 'New project')).toBeVisible()
  await app.keyboard.press('Escape')
  await chord(app, 'c', 'h')
  await expect(win(app, 'New habit')).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(win(app, 'New habit')).toBeHidden()
  await chord(app, 'g', 'j')
  await expect(app).toHaveURL(/#\/routine\/journal/)
  await chord(app, ',', 'k')
  await expect(app.getByRole('heading', { name: 'Shortcuts', exact: true })).toBeVisible()
  // What needs a project says so when there is none.
  await chord(app, 'c', 'm')
  await expect(app.getByText('New milestone goes in a project')).toBeVisible()
})

test('a pause shows what can follow, and typing stays typing', async ({ app }) => {
  await app.keyboard.press('g')
  const next = app.getByRole('dialog', { name: 'Go to' })
  await expect(next).toBeVisible()
  await expect(next.getByRole('button', { name: /All tasks/ })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(next).toBeHidden()

  await app.keyboard.press('n')
  const field = win(app, 'New task').getByLabel('Title')
  await field.pressSequentially('cn gt?')
  await expect(field).toHaveValue('cn gt?')
  // Alt+N opens the list even here, and what was written stays.
  await app.keyboard.press('Alt+n')
  const create = app.getByRole('dialog', { name: 'Create' })
  await expect(create).toBeVisible()
  await app.keyboard.press('s')
  await expect(win(app, /New snippet/)).toBeVisible()
  await expect(field).toHaveValue('cn gt?')
})

test('the keys of a project and of an open task', async ({ app }) => {
  await chord(app, 'c', 'p')
  await win(app, 'New project').getByText('No repo yet').click()
  await win(app, 'New project').getByLabel('Name').first().fill('Rocket')
  await win(app, 'New project').getByRole('button', { name: /Create|Add/ }).last().click()
  await expect(title(app)).toHaveText(/Rocket/)
  await app.keyboard.press('3')
  await expect(app).toHaveURL(/\/tasks/)
  await app.keyboard.press('n')
  await win(app, 'New task').getByLabel('Title').fill('Light the engine')
  await app.keyboard.press('Enter')
  await expect(win(app, 'New task')).toBeHidden()
  await app.getByRole('button', { name: 'Open Light the engine' }).click()
  const task = app.locator('[data-window^="task:"]')
  // Its keys work once its details are there.
  await expect(task.locator('[data-key="priority"] button')).toBeVisible()
  await app.keyboard.press('p')
  await expect(app.getByRole('option', { name: 'Urgent' })).toBeVisible()
  await app.keyboard.press('Escape')
  await app.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await app.keyboard.press('x')
  await expect(task.getByText('Done').first()).toBeVisible()
  await app.keyboard.press('Escape')
  await chord(app, 'c', 'm')
  await win(app, 'New milestone').getByLabel('Name').fill('First flight')
  await app.keyboard.press('Enter')
  await app.keyboard.press('2')
  await expect(app.getByText('First flight').first()).toBeVisible()
})

test('shortcuts are changed in Settings, with a way out of every conflict', async ({ app }) => {
  await go(app, '#/settings/shortcuts')
  // A free one.
  await setKeys(app, 'New note', 'C then N', 'y')
  await expect(app.getByText('“New note” is now Y')).toBeVisible()
  await chord(app, 'y')
  await expect(win(app, 'New note')).toBeVisible()
  await app.keyboard.press('Escape')
  await app.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(row(app, 'new.note').getByRole('button', { name: /Change C then N/ })).toBeVisible()

  // Swap.
  await setKeys(app, 'New note', 'C then N', 'c', 'd')
  const asks = app.getByRole('alertdialog', { name: 'These keys are taken' })
  await expect(asks).toContainText('C then D is “New doc”')
  await asks.getByRole('button', { name: 'Swap' }).click()
  await expect(row(app, 'new.doc')).toContainText('N')
  await expect(row(app, 'new.doc').getByRole('button', { name: /Change C then N/ })).toBeVisible()

  // Replace.
  await setKeys(app, 'New snippet', 'C then S', 'n')
  await asks.getByRole('button', { name: 'Replace' }).click()
  await expect(row(app, 'new.task').getByRole('button', { name: /Change N for/ })).toHaveCount(0)
  await chord(app, 'n')
  await expect(win(app, /New snippet/)).toBeVisible()
  await app.keyboard.press('Escape')

  // Cancel changes nothing, and neither do keys that can't be had.
  await setKeys(app, 'New project', 'C then P', 'g')
  await expect(asks).toContainText('shortcuts use these keys')
  await app.keyboard.press('Escape')
  await expect(asks).toBeHidden()
  await setKeys(app, 'New project', 'C then P', 'ControlOrMeta+t')
  await expect(app.getByRole('alert')).toContainText('The browser keeps these keys')
  await app.keyboard.press('Escape')
  await expect(row(app, 'new.project').getByRole('button', { name: /Change C then P/ })).toBeVisible()

  // Kept over a reload, and put back.
  await app.reload()
  await expect(row(app, 'new.note').getByRole('button', { name: /Change C then D/ })).toBeVisible()
  await app.getByRole('button', { name: /^Changed/ }).click()
  await expect(app.locator('.sc-row[data-command]')).toHaveCount(4)
  await app.getByRole('button', { name: 'Reset all shortcuts' }).click()
  await expect(app.getByText('Nothing changed yet')).toBeVisible()
})

test('they are found by pressing them, and by the picture of the keyboard', async ({ app }) => {
  await go(app, '#/settings/shortcuts')
  await app.getByRole('button', { name: 'Press keys' }).click()
  await chord(app, 'g', 'x')
  await expect(app.locator('.sc-row[data-command]')).toHaveCount(1)
  await expect(row(app, 'go.trash')).toBeVisible()
  await app.getByRole('button', { name: 'Show all' }).click()
  await app.locator('.kb-key', { hasText: /^C$/ }).click()
  await app.locator('.kb-key', { hasText: /^H$/ }).click()
  await expect(row(app, 'new.habit')).toBeVisible()
  await expect(app.getByText('Anywhere in the browser')).toHaveCount(0)
  await app.getByRole('button', { name: 'Show all' }).click()
  await expect(app.getByText('Anywhere in the browser')).toBeVisible()
})

test('“New task” pressed outside opens the form where it was asked', async ({ app, context }) => {
  const [worker] = context.serviceWorkers()
  await worker.evaluate(() => chrome.storage.session.set({ 'devflow-asked': { on: 'tab', run: 'new.task', at: Date.now() } }))
  await expect(win(app, 'New task')).toBeVisible()
  expect(await worker.evaluate(() => chrome.storage.session.get('devflow-asked'))).toEqual({})
})

test('Escape right after a menu opens closes it', async ({ app: page }) => {
  const r = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms)), open: boolean[] = []
    const b = [...document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].find(x => x.offsetWidth)!
    for (const after of [0, 5, 300]) {
      b.focus(); b.click(); await wait(after)
      const at = document.activeElement!
      at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait(400)
      open.push(b.getAttribute('aria-expanded') === 'true')
    }
    return open
  })
  expect(r).toEqual([false, false, false])
})

test('letters typed in an open list without a search choose from it, and are no shortcuts', async ({ app }) => {
  await go(app, '#/routine')
  await chord(app, 'c', 't')
  const form = win(app, 'New task')
  await expect(form).toBeVisible()
  await form.getByRole('combobox', { name: /Priority/ }).click()
  await expect(app.getByRole('listbox')).toBeVisible()
  await chord(app, 'g', 'j')
  await expect(app.getByRole('listbox')).toBeVisible()
  await app.waitForTimeout(500)
  await expect(app).toHaveURL(/#\/routine$/)
})
