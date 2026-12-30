import { seed } from '../support/seed'
import { expect, signIn, test } from '../support/fixtures'

test('what was done today: on Home, on the project’s overview, and as a filter of the tasks', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seed(github)
  await signIn(page, extensionId)
  // Two done today, one of them in no project; the others long ago.
  const { titles, projectId } = await page.evaluate(async () => {
    const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const base = await ask(indexedDB.open('devflow-v3')), store = base.transaction('tasks', 'readwrite').objectStore('tasks')
    const done = (await ask(store.getAll())).filter(t => t.status === 'Done' && t.projectId && !t.deletedAt)
    for (const [i, t] of done.entries()) await ask(store.put({ ...t, completedAt: new Date(Date.now() - (i ? 40 * 86_400_000 : 0)).toISOString() }))
    const loose = { ...done[0], id: `${done[0].id.slice(0, -1)}0`, title: 'Belongs to no project', projectId: null, milestoneId: null, parentId: null, number: null, completedAt: new Date().toISOString() }
    await ask(store.put(loose))
    base.close()
    return { titles: [done[0].title as string, done[1].title as string], projectId: done[0].projectId as string }
  })
  const card = page.locator('.day-tasks'), shot = async (name: string) => {
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/today-${name}.png` })
  }
  await page.goto(`chrome-extension://${extensionId}/index.html#/home?day=done`)
  await page.reload()
  await expect(page.locator('#snapshot')).toHaveCount(0)
  await expect(card.getByTestId('task-row')).toHaveCount(2)
  await expect(card).toContainText(titles[0])
  await expect(card).toContainText('Belongs to no project')
  await expect(card).not.toContainText(titles[1])
  await card.scrollIntoViewIfNeeded()
  await shot('home')

  // Their titles as text, to change and copy.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await card.getByRole('button', { name: 'As text' }).click()
  const editor = page.getByRole('dialog', { name: 'Done today' }), text = editor.getByRole('textbox', { name: 'Tasks' })
  await expect(text).toHaveValue(/^1\. .+\n2\. .+$/)
  const lines = (await text.inputValue()).split('\n').map(l => l.slice(3))
  expect(lines.sort()).toEqual([titles[0], 'Belongs to no project'].sort())
  await shot('text')
  await text.press('ControlOrMeta+End')
  await text.pressSequentially(', and tested')
  await editor.getByRole('button', { name: 'Copy' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^1\. .+\n2\. .+, and tested$/)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(editor.getByRole('button', { name: 'Copy' })).toBeVisible()
  await shot('text-390')
  await page.goto('about:blank')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html#/home?day=done`)
  await expect(card.getByTestId('task-row')).toHaveCount(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await card.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await shot('home-390')
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${projectId}?day=done`)
  await expect(card.getByTestId('task-row')).toHaveCount(1)
  await expect(card).toContainText(titles[0])
  await shot('project')

  await page.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  await page.getByRole('combobox', { name: 'Show' }).click()
  await page.getByRole('option', { name: /Done today/ }).click()
  await shot('filter')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('task-row')).toHaveCount(2)
  await expect(page.getByTestId('task-row').filter({ hasText: 'Belongs to no project' })).toBeVisible()
})
