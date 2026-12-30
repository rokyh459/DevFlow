import { test, expect, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

test('open windows come back after a reload and in a new tab, and a closed one stays closed', async ({ blank: page, github, extensionId, context }) => {
  const { relay, retry } = await seed(github)
  await signIn(page, extensionId)
  const base = `chrome-extension://${extensionId}/index.html`
  await page.goto(`${base}#/projects/${relay.id}/tasks?task=${retry.id}`)
  const task = (p = page) => p.getByRole('complementary', { name: 'Task details' })
  const snippet = (p = page) => p.getByRole('dialog', { name: 'New snippet' })
  await expect(task()).toBeVisible()

  // A form floating over another page, with the task's sheet still at the side.
  await page.goto(`${base}#/snippets`)
  await page.getByRole('button', { name: 'New snippet' }).dispatchEvent('click') // the task lies over it
  await expect(snippet()).toBeVisible()
  await expect(task()).toBeVisible()

  await page.reload()
  await expect(snippet()).toBeVisible()
  await expect(task()).toBeVisible()

  // Closed and opened again. Kept in this browser's localStorage, never in the records the backup pushes.
  expect(await page.evaluate(() => localStorage.getItem('devflow-windows'))).toContain('snippet')
  await page.close()
  const next = await context.newPage()
  await next.goto(base)
  await expect(snippet(next)).toBeVisible()
  await expect(task(next)).toBeVisible()

  await snippet(next).getByRole('button', { name: 'Cancel' }).click()
  await expect(snippet(next)).toHaveCount(0)
  await next.waitForTimeout(600)
  await next.reload()
  await expect(task(next)).toBeVisible()
  await expect(snippet(next)).toHaveCount(0)
})
