import { test, expect } from '../support/fixtures'

test('Everything folds, and keeps docs and notes that belong to no project', async ({ app }) => {
  const nav = app.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Notes' }).click()
  // Not the stand-in's field while the notes load: it is inert, which `fill` doesn't look at.
  await app.locator('[aria-label="Note"]:not([inert] *)').fill('Renew the passport')
  await app.getByRole('button', { name: 'Add note' }).click()
  await expect(app.locator('.note')).toContainText('Renew the passport')

  await nav.getByRole('link', { name: 'Docs' }).click()
  await app.getByLabel('Name of the new doc').fill('House rules')
  await app.getByRole('button', { name: 'Create doc' }).click()
  await expect(app).toHaveURL(/#\/inbox\/docs\/.+edit=1/)

  // Folded, only the open page stays in sight; it's remembered.
  const menu = nav.getByRole('button', { name: 'Everything', exact: true })
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('link', { name: 'Notes' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Docs' })).toBeVisible()
  await app.reload()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
})

test('a Markdown doc is written in place and kept as Markdown', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Docs')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /Docs/ }).click()
  await app.getByRole('button', { name: 'Create doc' }).click()
  const text = app.locator('.ProseMirror')
  // A plan keeps its sections: written under the first one.
  await text.getByRole('heading', { name: 'Goal' }).click()
  await app.keyboard.press('End'); await app.keyboard.press('Enter')
  await app.keyboard.type('We will write it down.')
  const body = () => app.evaluate(() => new Promise<string>(ok => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result[0].body) } }
  }))
  await expect.poll(body).toContain('## Goal\n\nWe will write it down.')
  await app.reload()
  await expect(app.locator('.ProseMirror')).toContainText('We will write it down.')
})

test('a web-page doc runs its own scripts in the sandbox, apart from DevFlow', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Pages')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /Docs/ }).click()
  await app.getByLabel('Name of the new doc').fill('Live chart')
  await app.getByRole('combobox', { name: 'Format' }).click()
  await app.getByRole('option', { name: /Web page/ }).click()
  await expect(app.getByRole('button', { name: /^Template:/ })).toHaveCount(0)
  await app.getByRole('button', { name: 'Create doc' }).click()
  await app.locator('textarea.code-edit').fill('<!DOCTYPE html><h1 id="t">Waiting</h1><script>document.getElementById("t").textContent = typeof chrome !== "undefined" && chrome.storage ? "Has extension APIs" : "Ran, sandboxed"</script>')
  const preview = app.frameLocator('.doc-preview iframe').frameLocator('iframe')
  await expect(preview.locator('h1')).toHaveText('Ran, sandboxed')
  await app.getByRole('button', { name: 'Save' }).click()
  // The preview's frame goes as the page's own comes: only then is there one to look in.
  await expect(app.locator('.doc-preview')).toHaveCount(0)
  await expect(app.frameLocator('[data-testid="page-doc"]').frameLocator('iframe').locator('h1')).toHaveText('Ran, sandboxed')
})

test('note kinds are the same in the filter, the add card and the menu', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await app.getByRole('textbox', { name: 'Note', exact: true }).fill('We ship on Friday')
  await app.getByRole('combobox', { name: 'Kind of note' }).click()
  const kinds = ['Note', 'Decision', 'Progress']
  await expect(app.getByRole('option')).toHaveText(kinds)
  await app.getByRole('option', { name: 'Decision' }).click()
  await app.keyboard.press('ControlOrMeta+Enter')
  await app.getByRole('combobox', { name: 'Filter by Kind' }).click()
  await expect(app.getByRole('option')).toHaveText([/^Note/, /^Decision/, /^Progress/])
  await app.keyboard.press('Escape')
  await app.getByRole('button', { name: 'Note actions' }).first().click()
  await expect(app.getByRole('menuitemradio')).toHaveText(kinds)
  await expect(app.getByRole('menuitemradio', { name: 'Decision' })).toHaveAttribute('aria-checked', 'true')
})

test('a note shows a preview, and opens in full beside its details', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await app.getByRole('textbox', { name: 'Note', exact: true }).fill(`Moving day\n\n${'Pack the books first. '.repeat(80)}\n\nThe last line`)
  await app.keyboard.press('ControlOrMeta+Enter')
  const card = app.locator('.note')
  await expect(card).not.toContainText('The last line')
  await card.getByRole('button', { name: 'Open Moving day' }).click()
  const dialog = app.getByRole('dialog')
  await expect(dialog.getByText('The last line')).toBeVisible()
  await expect(dialog.getByRole('complementary', { name: 'Details' })).toContainText('Written by')
  // Open to write in: a title typed is kept, closing the window right away included.
  await dialog.getByRole('textbox', { name: 'Title' }).fill('The move')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect(card.getByRole('heading')).toHaveText('The move')
})

test('handoffs have their own tab, and stay out of the notes', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  const tabs = app.getByRole('navigation', { name: 'Project' })
  await tabs.getByRole('link', { name: 'Handoff' }).click()
  await app.getByRole('button', { name: 'Write a handoff' }).click()
  const form = app.getByRole('dialog', { name: 'Write a handoff' })
  await form.getByLabel('Next').fill('Handle declined cards')
  await form.getByLabel('Already done').fill('Charging works in test mode')
  await form.getByRole('button', { name: 'Hand off' }).click()
  await expect(form).toBeHidden()
  await expect(app.locator('.handoff')).toContainText('The whole project')
  await expect(app.locator('.handoff-next')).toContainText('Handle declined cards')
  // Closed again the moment it shows, before what is in it has loaded (only the first time does it still have to).
  await app.evaluate(() => new Promise<void>(done => {
    new MutationObserver((_, seen) => {
      if (!document.querySelector('[data-window]')) return
      seen.disconnect(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); setTimeout(done, 1000)
    }).observe(document.body, { childList: true, subtree: true })
    document.querySelector<HTMLElement>('[aria-label="Open the handoff about The whole project"]')!.click()
  }))
  await expect(app).not.toHaveURL(/note=/)
  // The card opens the whole handoff.
  await app.getByRole('button', { name: 'Open the handoff about The whole project' }).click()
  await expect(app).toHaveURL(/note=/)
  await expect(app.getByRole('dialog', { name: 'Handoff' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(app).not.toHaveURL(/note=/)
  await app.getByRole('button', { name: 'Mark as done' }).click()
  await expect(app.getByText('No handoffs here')).toBeVisible()
  await app.getByRole('button', { name: 'Show all handoffs' }).click()
  await app.getByRole('button', { name: 'Handoff actions' }).click()
  await app.getByRole('menuitem', { name: 'Open it again' }).click()
  await expect(app.locator('.handoff-next')).toBeVisible()
  await tabs.getByRole('link', { name: 'Notes' }).click()
  await expect(app.getByText('No notes yet')).toBeVisible()
})

test('a folder needs a name of its own, and its button has no focus ring after a click', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  const button = app.getByRole('button', { name: 'New folder' }), form = app.getByRole('dialog', { name: 'New folder' })
  const outline = () => button.evaluate(el => getComputedStyle(el).outlineStyle)
  await button.click()
  await form.getByLabel('Name').pressSequentially('Design')
  await form.getByRole('button', { name: 'Create folder' }).click()
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  expect(await outline()).toBe('none')
  // The same name again is refused in the form, which stays open.
  await button.click()
  await form.getByLabel('Name').pressSequentially('design')
  await app.keyboard.press('Enter')
  await expect(form.getByRole('alert')).toHaveText('There is already a folder called “Design” here.')
  await expect(app.getByRole('list', { name: 'Folders' }).getByRole('listitem')).toHaveCount(1)
  await form.getByRole('button', { name: 'Cancel' }).click()
  // With the keyboard, the ring is there again.
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  await app.keyboard.press('Enter')
  await form.getByLabel('Name').pressSequentially('Research')
  await app.keyboard.press('Enter')
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  expect(await outline()).toBe('solid')
})

test('beside the list of docs each side scrolls by itself, and a picture fits its frame', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 700 })
  await app.evaluate(() => { location.hash = '#/inbox/docs' })
  await app.getByRole('heading', { level: 1, name: 'Docs' }).waitFor()
  await expect(app.locator('.main .skel')).toHaveCount(0) // a skeleton takes no input
  // A picture much taller than the screen, a long text, and enough docs for a long list.
  const png = await app.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 2400; const x = c.getContext('2d')!; x.fillStyle = '#335'; x.fillRect(0, 0, 1200, 2400); return c.toDataURL('image/png').split(',')[1] })
  const long = Array.from({ length: 120 }, (_, i) => `Line ${i}\n\n`).join('')
  await app.locator('input[type="file"]').first().setInputFiles([
    { name: 'tall.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, { name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(long) },
    { name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from(['Name,Size', ...Array.from({ length: 45 }, (_, i) => `Row ${i},${i}`)].join('\n')) },
    ...Array.from({ length: 24 }, (_, i) => ({ name: `note-${i}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`note ${i}`) })),
  ])
  const side = app.getByRole('navigation', { name: 'Docs', exact: true })
  const open = async (name: string) => app.evaluate(async name => {
    const docs = await new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } })
    const id = docs.find(d => (d.file?.name ?? d.title) === name || d.title === name.replace(/\.md$/, ''))?.id
    if (id) location.hash = `#/inbox/docs/${id}`
    return !!id
  }, name)
  const tops = () => app.evaluate(() => ['.main', '.doc-side-list', '.doc-scroll'].map(s => Math.round(document.querySelector(`${s} .scroll-area-inner`)!.scrollTop)))

  await expect.poll(() => open('note-23.txt'), { timeout: 20_000 }).toBe(true) // the last of them is in
  await expect.poll(() => open('tall.png')).toBe(true)
  const frame = app.locator('.img-stage'), picture = frame.locator('img')
  await expect(picture).toBeVisible()
  const f = (await frame.boundingBox())!, p = (await picture.boundingBox())!
  expect(p.y).toBeGreaterThan(f.y)
  expect(p.y + p.height).toBeLessThan(f.y + f.height)
  expect(f.y + f.height).toBeLessThanOrEqual(700)

  await expect.poll(() => open('long.md')).toBe(true)
  await expect(app.getByText('Line 3', { exact: true })).toBeVisible()
  const before = (await tops())[1]
  await app.mouse.move(800, 400)
  await app.mouse.wheel(0, 300)
  await expect.poll(async () => (await tops())[2]).toBeGreaterThan(200)
  expect((await tops()).slice(0, 2)).toEqual([0, before])
  const read = (await tops())[2]
  await side.hover()
  await app.mouse.wheel(0, before ? -5000 : 5000)
  await expect.poll(async () => (await tops())[1]).not.toBe(before)
  await app.waitForTimeout(300)
  expect([(await tops())[0], (await tops())[2]]).toEqual([0, read])
  // Out of list to scroll: the doc still stays where it was.
  await app.mouse.wheel(0, before ? -5000 : 5000)
  await app.waitForTimeout(300)
  expect([(await tops())[0], (await tops())[2]]).toEqual([0, read])

  // The wheel over a table moves the doc too.
  await open('rows.csv')
  await expect(app.getByRole('cell', { name: 'Row 3', exact: true })).toBeVisible()
  await app.mouse.move(800, 400)
  await app.mouse.wheel(0, 400)
  await expect.poll(async () => (await tops())[2]).toBeGreaterThan(200)

  // Another doc changes only the doc: the header and the list are the same ones, and nothing of them loads.
  await app.evaluate(() => {
    const keep = ['.page-head', '.doc-side', '.doc-side-list .scroll-area-inner'].map(s => document.querySelector(s)!)
    const w = window as any
    w.broken = []
    const look = () => { if (keep.some(el => !el.isConnected)) w.broken.push('rebuilt'); if (document.querySelector('.page-head .skel, .doc-side .skel, .page > .skel')) w.broken.push('loading'); w.looking = requestAnimationFrame(look) }
    look()
  })
  for (const name of ['note-3.txt', 'tall.png', 'rows.csv']) { await side.getByRole('link', { name }).click(); await expect(app.getByRole('heading', { level: 1 })).toContainText(name.split('.')[0]); await app.waitForTimeout(700) }
  expect(await app.evaluate(() => { cancelAnimationFrame((window as any).looking); return (window as any).broken })).toEqual([])

  // The list can be hidden: the doc takes its room, the next doc and a reload keep it so, and the same button brings it back.
  const wide = async () => (await app.locator('#root .doc-scroll').boundingBox())!.width
  const was = await wide()
  await side.getByRole('button', { name: 'Hide the list of docs' }).click()
  await expect(side.getByRole('link')).toHaveCount(0)
  await expect.poll(wide).toBeGreaterThan(was + 100)
  await open('note-3.txt')
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(side.getByRole('button', { name: 'Show the list of docs' })).toBeVisible()
  await expect(side.getByRole('link')).toHaveCount(0)
  await side.getByRole('button', { name: 'Show the list of docs' }).press('Enter')
  await expect(side.getByRole('link', { name: 'note-3.txt' })).toBeInViewport()
  await expect.poll(wide).toBe(was)
  if (process.env.OUT) {
    for (const [n, name, w] of [['img', 'tall.png', 1280], ['md', 'long.md', 1280], ['txt', 'note-3.txt', 1280], ['csv', 'rows.csv', 1280], ['img-narrow', 'tall.png', 420], ['md-narrow', 'long.md', 420]] as const) {
      await app.setViewportSize({ width: w, height: 700 }); await open(name); await app.waitForTimeout(900); await app.screenshot({ path: `${process.env.OUT}/doc-${n}.png` })
    }
  }
})
