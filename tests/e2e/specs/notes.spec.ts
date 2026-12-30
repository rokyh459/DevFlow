import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** Notes written with headings and lists, and the tasks made from them. */

const table = <T,>(page: Page, name: string) => page.evaluate(name => new Promise<any[]>(ok => {
  const r = indexedDB.open('devflow-v3')
  r.onsuccess = () => { const q = r.result.transaction(name).objectStore(name).getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } }
}), name) as Promise<T[]>
type Task = { id: string; title: string; parentId: string | null; order: number; status: string; priority: string; dueDate: string | null; dueTime: string | null; deletedAt: string | null }
const note = async (page: Page) => (await table<{ body: string }>(page, 'notes'))[0]?.body
/** The tasks as an outline, in their order. */
const outline = async (page: Page) => {
  const all = (await table<Task>(page, 'tasks')).filter(t => !t.deletedAt).sort((a, b) => a.order - b.order)
  return all.filter(t => !t.parentId).map(t => [t.title, ...all.filter(k => k.parentId === t.id).map(k => k.title)].join(' > '))
}
const box = (app: Page) => app.locator('.note-rich [aria-label="Note"]')
async function write(app: Page, ...lines: string[]) {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await box(app).click()
  for (const l of lines) l === '\n' ? await app.keyboard.press('Enter') : await app.keyboard.type(l)
}
const save = (app: Page) => app.keyboard.press('ControlOrMeta+Enter')
const shot = async (app: Page, name: string) => { if (process.env.NOTE_SHOTS) await app.screenshot({ path: `${process.env.NOTE_SHOTS}/${name}.png`, animations: 'disabled' }) }
const PLAN = ['# Launch', '\n', '- Write the post', '\n', 'Tell people', '\n', 'Book a room', '\n', '\n', '## Shop', '\n', '[] Milk', '\n', 'Bread']

test('typing makes the blocks, and the note is kept as Markdown', async ({ app }) => {
  await write(app, ...PLAN, '\n', '\n', '1. First', '\n', 'Second', '\n', '\n', '> Said', '\n', '\n', '- [x] Done')
  await expect(box(app).locator('h1')).toHaveText('Launch')
  await shot(app, 'write')
  await save(app)
  await expect(box(app)).toHaveText('')
  await expect(box(app).locator('p.is-empty')).toHaveAttribute('data-placeholder', /Write a note/)
  await expect.poll(() => note(app)).toBe('# Launch\n\n- Write the post\n- Tell people\n- Book a room\n\n## Shop\n\n- [ ] Milk\n- [ ] Bread\n\n1. First\n2. Second\n\n> Said\n\n- [x] Done')
})

test('“/” offers the blocks, by arrows or by name, and Escape only closes it', async ({ app }) => {
  await write(app, '/')
  await expect(app.locator('.ed-slash').getByRole('option')).toHaveCount(13)
  await shot(app, 'slash')
  await app.keyboard.press('Escape')
  await expect(app.locator('.ed-slash')).toHaveCount(0)
  await app.keyboard.press('Backspace')
  await app.keyboard.type('/num')
  await app.keyboard.press('Enter')
  await app.keyboard.type('One')
  await expect(box(app).locator('ol li')).toHaveText('One')
  await save(app)
  // In the window too, where Escape on the menu doesn't leave the note.
  await app.locator('.note-open').click()
  const win = app.getByRole('dialog')
  await win.locator('.ProseMirror').press('Control+End')
  await app.keyboard.press('Enter'); await app.keyboard.press('Enter')
  await app.keyboard.type('/table')
  const menu = app.locator('.ed-slash')
  await expect(menu.getByRole('option')).toHaveCount(1)
  await shot(app, 'window-slash')
  await app.keyboard.press('Escape')
  await expect(win.locator('.ProseMirror')).toBeVisible()
  await expect(menu).toHaveCount(0)
})

test('opening a note doesn’t change it, and a checkbox ticks in the open note', async ({ app }) => {
  await write(app, 'Line one'); await app.keyboard.press('Shift+Enter'); await app.keyboard.type('line two')
  for (const l of ['\n', '[] Milk', '\n', 'Bread']) l === '\n' ? await app.keyboard.press('Enter') : await app.keyboard.type(l)
  await save(app)
  await expect(box(app)).toHaveText('')
  const before = await note(app)
  expect(before).toBe('Line one\nline two\n\n- [ ] Milk\n- [ ] Bread')
  await app.locator('.note-open').click()
  const win = app.getByRole('dialog')
  // Open to write in from the start, and opening it saves nothing.
  await expect(win.locator('.note-editor .ProseMirror')).toBeVisible()
  await app.waitForTimeout(1000)
  expect(await note(app)).toBe(before)
  await win.getByRole('checkbox', { name: 'Bread' }).click()
  await expect(win.getByRole('checkbox', { name: 'Bread' })).toBeChecked()
  await expect(win.getByRole('checkbox', { name: 'Milk' })).not.toBeChecked()
  await expect.poll(() => note(app)).toBe(before.replace('[ ] Bread', '[x] Bread'))
  // The details fold away and stay folded.
  await win.getByRole('button', { name: 'Hide the details' }).click()
  await expect(win.locator('.side-props')).toBeHidden()
  await win.getByRole('button', { name: 'Show the details' }).click()
  await expect(win.locator('.side-props')).toBeVisible()
})

test('headings and their lists become tasks with subtasks, put in order and dated first', async ({ app }) => {
  await write(app, ...PLAN)
  await save(app)
  await expect(app.locator('.note-open')).toBeVisible()
  await shot(app, 'card')
  await app.locator('.note-open').click()
  await shot(app, 'read')
  await app.getByRole('dialog').getByRole('button', { name: 'Make 7 tasks' }).click()
  const win = app.getByRole('dialog', { name: /Tasks|Make tasks/ }), rows = win.getByRole('listitem')
  const titles = () => rows.evaluateAll(els => els.map(e => (e.getAttribute('data-depth') === '1' ? '-' : '') + e.querySelector<HTMLInputElement>('.nt-title')!.value))
  expect(await titles()).toEqual(['Launch', '-Write the post', '-Tell people', '-Book a room', 'Shop', '-Milk', '-Bread'])
  await shot(app, 'make')

  const grip = (i: number) => rows.nth(i).locator('.nt-grip')
  const drag = async (from: number, to: number, dx = 0, drop = true) => {
    // Not while the rows still glide to their places.
    await expect.poll(() => win.locator('.nt-list').evaluate(l => l.getAnimations({ subtree: true }).filter(a => a.timeline === document.timeline && a.playState === 'running').length)).toBe(0)
    const a = (await grip(from).boundingBox())!, b = (await rows.nth(to).boundingBox())!
    await app.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await app.mouse.down()
    await app.mouse.move(a.x + a.width / 2 + dx, b.y + (to > from ? b.height - 6 : 6), { steps: 12 })
    if (drop) await app.mouse.up()
  }
  // A subtask to the top of its list, then given up with Escape, which leaves the window open.
  await drag(3, 1)
  await expect.poll(titles).toEqual(['Launch', '-Book a room', '-Write the post', '-Tell people', 'Shop', '-Milk', '-Bread'])
  await drag(1, 3, 0, false)
  await shot(app, 'dragging')
  await app.keyboard.press('Escape'); await app.mouse.up()
  expect(await titles()).toEqual(['Launch', '-Book a room', '-Write the post', '-Tell people', 'Shop', '-Milk', '-Bread'])
  // A task goes with its subtasks.
  await drag(4, 0)
  await expect.poll(titles).toEqual(['Shop', '-Milk', '-Bread', 'Launch', '-Book a room', '-Write the post', '-Tell people'])
  // Sideways, by hand and by keyboard.
  await drag(6, 6, -60)
  await expect.poll(titles).toEqual(['Shop', '-Milk', '-Bread', 'Launch', '-Book a room', '-Write the post', 'Tell people'])
  await grip(6).press('ArrowUp')
  await expect(grip(5)).toBeFocused()
  await grip(5).press('ArrowDown'); await grip(6).press('ArrowRight'); await grip(6).press('ArrowLeft'); await grip(6).press('ArrowLeft')
  await expect.poll(titles).toEqual(['Shop', '-Milk', '-Bread', 'Launch', '-Book a room', '-Write the post', 'Tell people'])

  // Renamed, left out and put back, one added, dated with a time, given a priority.
  await rows.nth(1).locator('.nt-title').fill('Oat milk')
  await win.getByRole('button', { name: 'Leave out “Launch”' }).click()
  await expect(rows).toHaveCount(4)
  await win.getByRole('button', { name: 'Put back' }).click()
  await expect(rows).toHaveCount(7)
  await win.getByRole('button', { name: 'Leave out “Bread”' }).click()
  await rows.nth(1).locator('.nt-title').press('Enter')
  await app.keyboard.type('Eggs')
  await win.getByRole('button', { name: /^Due date of “Shop”/ }).click()
  await app.getByRole('button', { name: 'Tomorrow', exact: true }).click()
  const time = app.locator('.cal-time input').first()
  await time.fill('09:30'); await time.press('Enter')
  await expect(app.locator('.cal-pop')).toHaveCount(0)
  await win.getByRole('combobox', { name: 'Priority of “Shop”' }).click()
  await app.getByRole('option', { name: 'High' }).click()
  await shot(app, 'ready')
  await win.getByRole('button', { name: 'Make 7 tasks' }).click()
  await expect(win).toBeHidden()
  await expect.poll(() => outline(app)).toEqual(['Shop > Oat milk > Eggs', 'Launch > Book a room > Write the post', 'Tell people'])
  const shop = (await table<Task>(app, 'tasks')).find(t => t.title === 'Shop')!
  expect(shop).toMatchObject({ priority: 'High', dueTime: '09:30' })
  expect(shop.dueDate).toBeTruthy()
  await app.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => outline(app)).toEqual([])
})

test('a note without lists is one task, made from the open note', async ({ app }) => {
  await write(app, 'Only words')
  await save(app)
  await expect(app.locator('.note')).toContainText('Only words')
  await expect(app.getByRole('button', { name: 'Make tasks' })).toHaveCount(0)
  await app.locator('.note-open').click()
  await app.getByRole('button', { name: 'Make a task', exact: true }).click()
  const win = app.getByRole('dialog', { name: /Tasks|Make tasks/ })
  await win.getByRole('button', { name: 'Add a task' }).click()
  await app.keyboard.type('A step')
  await win.locator('.nt-grip').nth(1).press('ArrowRight')
  await win.getByRole('button', { name: 'Make 2 tasks' }).click()
  await expect.poll(() => outline(app)).toEqual(['Only words > A step'])
})

test('every button at the foot of a note’s details fits in the panel', async ({ app }) => {
  await write(app, '# Many', '\n', ...Array.from({ length: 25 }, (_, i) => [i ? `Step ${i}` : '- Step 0', '\n']).flat())
  await save(app)
  await app.locator('.note-open').click()
  const foot = app.locator('.note-side > footer')
  for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 844 })
    const show = app.getByRole('button', { name: 'Show the details' })
    if (await show.isVisible()) await show.click()
    await expect(foot.getByRole('button', { name: 'Make 26 tasks' })).toBeVisible()
    await expect.poll(() => foot.evaluate(f => {
      const edge = f.closest('.note-side')!.getBoundingClientRect()
      return [...f.querySelectorAll('button')].filter(b => { const r = b.getBoundingClientRect(); return r.right > edge.right || r.left < edge.left }).length
    })).toBe(0)
    await shot(app, `details-foot-${width}`)
  }
})

test('a click beside the text of a long note writes on that line, and doesn’t scroll', async ({ app }) => {
  await write(app, '# Many', '\n', ...Array.from({ length: 40 }, (_, i) => [i ? `Step ${i}` : '- Step 0', '\n']).flat())
  await save(app)
  await app.locator('.note-open').click()
  const rich = app.locator('.note-editor .note-rich'), line = rich.locator('li', { hasText: /^Step 5$/ })
  await expect(line).toBeVisible()
  await rich.evaluate(e => { e.scrollTop = 40 })
  const top = () => rich.evaluate(e => e.scrollTop)
  const at = () => app.evaluate(() => { const s = getSelection()!; return [s.anchorNode?.textContent, s.anchorOffset] })
  const area = (await rich.boundingBox())!, row = (await line.boundingBox())!
  const y = row.y + row.height / 2
  for (const [x, where] of [[area.x + 8, 0], [area.x + area.width - 24, 6]] as const) {
    await app.mouse.click(x, y)
    await expect.poll(at).toEqual(['Step 5', where])
    await app.waitForTimeout(200) // a scroll would come a frame later
    expect(await top()).toBe(40)
  }
  // Under the last line it still goes on at the end.
  await rich.evaluate(e => { e.scrollTop = e.scrollHeight })
  await app.mouse.click(area.x + 60, area.y + area.height - 5)
  await app.keyboard.type('!')
  await expect(rich.locator('.ProseMirror > :last-child')).toHaveText(/!$/)
})

for (const [look, scheme, width] of [['wide-dark', 'dark', 1280], ['narrow', 'light', 390], ['narrow-dark', 'dark', 390]] as const)
  test(`look: ${look}`, async ({ app }) => {
    test.skip(!process.env.NOTE_SHOTS, 'pictures only')
    await write(app, ...PLAN)
    await save(app)
    await app.emulateMedia({ colorScheme: scheme })
    await app.setViewportSize({ width, height: 844 })
    await shot(app, `${look}-card`)
    await app.getByRole('button', { name: 'Make tasks' }).click()
    await expect(app.getByRole('listitem').first()).toBeVisible()
    await shot(app, `${look}-make`)
    await app.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await app.locator('.note-open').click()
    await shot(app, `${look}-read`)
    await app.locator('.note-editor .ProseMirror').press('Control+End')
    await app.keyboard.press('Enter'); await app.keyboard.press('Enter'); await app.keyboard.type('/')
    await shot(app, `${look}-edit`)
  })

test('an open note’s text takes the width there is, and a long title wraps', async ({ app }) => {
  await app.setViewportSize({ width: 1600, height: 900 })
  await write(app, '# One', '\n', 'Text')
  await save(app)
  await app.locator('.note-open').click()
  const win = app.getByRole('dialog'), text = win.locator('.ProseMirror'), title = win.getByLabel('Title')
  await win.getByRole('button', { name: 'Hide the details' }).click()
  const spare = () => text.evaluate(t => { const box = t.closest('.note-rich')!, s = getComputedStyle(box); return Math.abs(Math.round(box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - t.getBoundingClientRect().width)) })
  await expect.poll(() => text.evaluate(t => t.getBoundingClientRect().width)).toBeGreaterThan(800)
  expect(await spare()).toBe(0)
  const one = (await title.boundingBox())!.height
  await title.fill('A title that says a good deal more than fits on a single line of this window, so that it has to go on to the next one')
  await expect.poll(async () => (await title.boundingBox())!.height).toBeGreaterThan(one + 20)
  expect(await title.evaluate(t => t.scrollHeight - t.clientHeight)).toBeLessThanOrEqual(0)
  // Enter leaves the title for the text, and adds no line to it.
  await title.press('Enter')
  await expect(text).toBeFocused()
  await expect(title).not.toHaveValue(/\n/)
})
