import { seed } from './seed'
import { expect, signIn, test } from './fixtures'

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
  const card = page.locator('.home-list').filter({ hasText: /^Done today/ }), shot = async (name: string) => {
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/today-${name}.png` })
  }
  await page.goto(`chrome-extension://${extensionId}/index.html#/home`)
  await page.reload()
  await expect(card.getByTestId('task-row')).toHaveCount(2)
  await expect(card).toHaveCount(1) // the one drawn while loading has faded out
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
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^1\. .+\r?\n2\. .+, and tested$/)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(editor.getByRole('button', { name: 'Copy' })).toBeVisible()
  await shot('text-390')
  await page.goto('about:blank')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html#/home`)
  await expect(card.getByTestId('task-row')).toHaveCount(2)
  await expect(card).toHaveCount(1) // the one drawn while loading has faded out
  await page.setViewportSize({ width: 390, height: 844 })
  await card.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await shot('home-390')
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${projectId}`)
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

test('ticked tasks are copied as a numbered list, in the order they are shown', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seed(github)
  await signIn(page, extensionId)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const rows = page.getByTestId('task-row'), dock = page.getByRole('toolbar', { name: 'Selected rows' })
  await rows.nth(2).getByRole('checkbox', { name: 'Select' }).check()
  await rows.nth(0).getByRole('checkbox', { name: 'Select' }).check()
  const titles = [await rows.nth(0).locator('.row-title').innerText(), await rows.nth(2).locator('.row-title').innerText()]
  await dock.getByRole('button', { name: 'Copy list' }).click()
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r/g, ''))).toBe(`1. ${titles[0]}\n2. ${titles[1]}`)
  await expect(page.getByText('Copied 2 tasks as a list')).toBeVisible()
  await expect(dock).toContainText('2')
  for (const width of [1280, 800, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await page.waitForTimeout(400)
    const box = (await dock.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(await dock.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/copy-list-${width}.png` })
  }
})

test('before and after lunch: tasks of any project, ticked and copied as a numbered list', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seed(github)
  await signIn(page, extensionId)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: process.env.SHOTS_DIR + '/lunch-' + name + '.png' }) }
  const card = page.locator('.home-list').filter({ hasText: /^Done today/ })
  await card.scrollIntoViewIfNeeded()
  await shot('home')
  for (const name of ['Before lunch', 'After lunch']) {
    await card.getByRole('button', { name }).click()
    const win = page.getByRole('dialog', { name }), text = win.getByRole('textbox', { name: 'List' }), boxes = win.getByRole('checkbox')
    await expect(win.getByRole('button', { name: 'Copy' })).toBeDisabled()
    await boxes.nth(0).check()
    await boxes.nth(1).check()
    await expect(text).toHaveValue(/^1\. .+\n2\. .+$/)
    await shot(name.split(' ')[0].toLowerCase())
    const second = (await text.inputValue()).split('\n')[1].slice(3)
    await boxes.nth(0).uncheck()
    await expect(text).toHaveValue('1. ' + second)
    await win.getByRole('button', { name: 'Copy' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('1. ' + second)
    // Completed ones too; what is ticked stays while the filter changes.
    await win.getByRole('button', { name: 'Completed', exact: true }).click()
    await expect(win.locator('.check-desc').first()).toContainText('Done')
    expect(await win.locator('.check-desc').allInnerTexts()).toEqual((await win.locator('.check-desc').allInnerTexts()).filter(t => t.includes('Done')))
    await shot('completed')
    await boxes.nth(0).check()
    await expect(text).toHaveValue(/^1\. .+\n2\. .+$/)
    await boxes.nth(0).uncheck()
    await win.getByRole('button', { name: 'Open', exact: true }).click()
    await expect(boxes.nth(1)).toBeChecked()
    // Starts over, ticks too; Undo brings both back.
    await win.getByRole('button', { name: 'Reset the list' }).click()
    await expect(text).toHaveValue('')
    await expect(boxes.nth(1)).not.toBeChecked()
    await expect(win.getByRole('button', { name: 'Reset the list' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
    await expect(text).toHaveValue('1. ' + second)
    await expect(boxes.nth(1)).toBeChecked()
    await win.getByRole('searchbox').fill('zzzz')
    await expect(win.getByText('No tasks match “zzzz”.')).toBeVisible()
    await win.getByRole('searchbox').fill('')
    if (name === 'Before lunch') await win.getByRole('button', { name: /Minimize/ }).click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('after-390')
  await page.reload()
  await card.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await shot('home-390')
})
