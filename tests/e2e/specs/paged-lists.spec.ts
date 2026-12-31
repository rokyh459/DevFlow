import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** This many tasks of each status, in no project. */
const fill = (page: Page, counts: Record<string, number>) => page.evaluate(async counts => {
  const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const base = await done(indexedDB.open('devflow-v3')), store = base.transaction('tasks', 'readwrite').objectStore('tasks')
  const [like] = await done(store.getAll()), at = new Date().toISOString()
  await done(store.clear())
  for (const [status, count] of Object.entries(counts)) {
    for (let i = 1; i <= count; i++) {
      const id = `${status.replace(/\W/g, '')}${String(i).padStart(3, '0')}`
      await done(store.put({ ...like, id, title: `${status} ${i}`, status, order: i, completedAt: status === 'Done' ? at : null }))
    }
  }
  base.close()
}, counts)

const start = async (app: Page, counts: Record<string, number>) => {
  await app.getByRole('link', { name: 'Tasks' }).first().click()
  await app.getByLabel(/^Write down anything|^Add a task/).first().fill('One to copy')
  await app.keyboard.press('Enter')
  await expect(app.getByTestId('task-row')).toHaveCount(1)
  await fill(app, counts)
  await app.reload()
}

test('tasks: each status has pages of its own, on a wide window and a narrow one', async ({ app }) => {
  await start(app, { 'In Progress': 12, Todo: 25, Backlog: 3, Done: 14 })
  const block = (name: string) => app.locator('.section').filter({ has: app.getByRole('heading', { name: new RegExp(`^${name}`) }) })
  const rows = (name: string) => block(name).getByTestId('task-row')
  const pages = (name: string) => app.getByRole('navigation', { name: `Pages of ${name}` })
  await expect(rows('Todo')).toHaveCount(10)
  await expect(rows('In Progress')).toHaveCount(10)
  await expect(rows('Backlog')).toHaveCount(3)
  await expect(pages('Backlog')).toHaveCount(0)
  await expect(pages('Todo')).toContainText('1–10 of 25 tasks')

  await pages('Todo').getByRole('button', { name: 'Last page' }).click()
  await expect(rows('Todo')).toHaveCount(5)
  await expect(pages('In Progress')).toContainText('1–10 of 12 tasks')
  await block('Finished').getByRole('button', { name: 'Show' }).click()
  await expect(pages('Finished')).toContainText('1–10 of 14 tasks')

  // What was typed here is shown, whatever page was open.
  await app.getByLabel(/^Write down anything|^Add a task/).first().fill('Typed just now')
  await app.keyboard.press('Enter')
  await expect(rows('Todo').filter({ hasText: 'Typed just now' })).toBeVisible()

  for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 900 })
    await expect.poll(() => app.evaluate(() => document.getAnimations().filter(a => a instanceof CSSTransition && a.playState === 'running').length)).toBe(0)
    if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/paged-${width}.png`, fullPage: true })
    await pages('Todo').scrollIntoViewIfNeeded()
    if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/paged-pager-${width}.png` })
    const over = await app.evaluate(() => Math.max(...[...document.querySelectorAll('.dt-pager')].map(p => p.getBoundingClientRect().right)) - innerWidth)
    expect(over, `the pages fit at ${width}px`).toBeLessThanOrEqual(0)
    expect((await pages('Todo').boundingBox())!.height, `the pages are on one line at ${width}px`).toBeLessThan(64)
  }
})

test('the board: a long column shows 20, then more', async ({ app }) => {
  await start(app, { Todo: 45, Done: 21 })
  await app.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click()
  const column = app.getByRole('listitem', { name: 'Todo, 45 tasks' }), cards = column.locator('.board-card')
  await expect(cards).toHaveCount(20)
  if (process.env.SHOTS_DIR) { await column.getByRole('button', { name: 'Show more of Todo' }).scrollIntoViewIfNeeded(); await app.screenshot({ path: `${process.env.SHOTS_DIR}/paged-board.png` }) }
  await column.getByRole('button', { name: 'Show more of Todo' }).click()
  await expect(cards).toHaveCount(40)
  await column.getByRole('button', { name: 'Show more of Todo' }).click()
  await expect(cards).toHaveCount(45)
  await expect(column.getByRole('button', { name: 'Show more of Todo' })).toHaveCount(0)
  await expect(app.getByRole('listitem', { name: 'Done, 21 tasks' }).locator('.board-card')).toHaveCount(20)
})

test('Trash and a task’s subtasks have pages, and a new subtask is in view', async ({ app }) => {
  await start(app, { Todo: 23 })
  await app.getByRole('button', { name: 'Open Todo 23' }).click()
  const add = app.getByLabel(/^Add a subtask/)
  for (let i = 1; i <= 11; i++) {
    await add.fill(`Part ${i}`)
    await app.keyboard.press('Enter')
    await expect(add).toHaveValue('')
  }
  const window = app.locator('.win').filter({ has: add })
  await expect(window.getByTestId('task-row').filter({ hasText: 'Part 11' })).toBeVisible()
  await expect(app.getByRole('navigation', { name: 'Pages of Subtasks' })).toContainText('11–11 of 11 subtasks')

  await app.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const base = await done(indexedDB.open('devflow-v3')), store = base.transaction('tasks', 'readwrite').objectStore('tasks')
    for (const t of await done(store.getAll())) if (!t.parentId && t.title !== 'Todo 23') await done(store.put({ ...t, deletedAt: new Date().toISOString() }))
    base.close()
  })
  await app.goto(app.url().replace(/#.*/, '#/trash'))
  await app.reload()
  await expect(app.getByRole('navigation', { name: 'Pages', exact: true })).toContainText('1–20 of 22 items')
})
