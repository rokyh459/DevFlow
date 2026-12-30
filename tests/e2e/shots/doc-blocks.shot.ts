import { mkdirSync } from 'node:fs'
import { test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: every block of the doc editor, inserted from “/” one by one, with what each saves. SHOTS=1 npx playwright test doc-blocks */
const OUT = process.env.OUT ?? 'build/test-results/doc-blocks'
const BLOCKS = (process.env.BLOCKS ?? 'Text,Heading 1,Heading 2,Heading 3,Bulleted list,Numbered list,To-do list,Quote,Code,Table,Divider,Callout: note,Callout: tip,Callout: warning,Steps,Toggle,Tabs,Cards,Diagram,Roadmap,Task table,Picture,Video,Embed').split(',')

test('doc blocks', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(240_000)
  mkdirSync(OUT, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(`${e.message}\n${e.stack}`))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  const { signIn } = await import('../support/fixtures')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const id = await page.evaluate(async projectId => (await (window as any).__devflowAct?.('doc.create', { projectId, title: 'Blocks', format: 'md', body: 'Start' }))?.id, relay.id)
  const docs = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } }))
  const doc = id ?? docs.find(d => d.format === 'md' && d.template === 'blank')?.id ?? docs.find(d => d.format === 'md').id
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs/${doc}`)
  const text = page.locator('.ProseMirror')
  await text.waitFor()
  const body = () => page.evaluate(i => new Promise<string>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').get(i); q.onsuccess = () => ok(q.result.body) } }), doc)
  for (const name of BLOCKS) {
    const before = await body()
    await text.press('Control+End')
    await page.keyboard.press('Enter')
    await page.keyboard.type(`/${name.split(':').pop()!.trim().split(' ')[0]}`)
    await page.waitForTimeout(150)
    const option = page.locator('.ed-slash [role=option]', { hasText: name }).first()
    if (!(await option.count())) { console.log(`✗ ${name}: not in the menu`); await page.keyboard.press('Escape'); continue }
    await option.click()
    await page.keyboard.type('x')
    await page.waitForTimeout(1700)
    const after = await body()
    if (process.env.FULL) console.log(after)
    const added = after.length > before.length ? after.slice(after.indexOf(before.trim().split('\n').pop()!) + before.trim().split('\n').pop()!.length).trim() : '(nothing saved)'
    console.log(`${added === '(nothing saved)' ? '✗' : '✓'} ${name}:\n${added.split('\n').map(l => `    ${l}`).join('\n')}`)
    await page.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '-')}.png` })
  }
  // An embed from a link, resized from its side.
  await text.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('/embed'); await page.waitForTimeout(150)
  await page.locator('.ed-slash [role=option]', { hasText: 'Embed' }).first().click()
  const ask = page.locator('.ed-ask-link input').last()
  await ask.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await ask.press('Enter')
  const frame = page.locator('.ed-embed .ed-resize').last()
  await frame.waitFor(); await frame.hover(); await page.waitForTimeout(200)
  const r = (await frame.boundingBox())!
  await page.mouse.move(r.x + r.width - 2, r.y + r.height / 2); await page.mouse.down()
  await page.mouse.move(r.x + r.width * 0.75, r.y + r.height / 2, { steps: 8 })
  await page.screenshot({ path: `${OUT}/z-embed-resizing.png` })
  console.log('MID-DRAG:', await frame.evaluate(el => `${el.getAttribute('style')} ${el.getBoundingClientRect().width}`))
  await page.mouse.up(); await page.waitForTimeout(1700)
  console.log('AFTER:', await frame.evaluate(el => `${el.getAttribute('style')} ${el.getBoundingClientRect().width} parent ${el.parentElement!.className} ${el.parentElement!.getBoundingClientRect().width}`))
  await frame.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/z-embed.png` })
  // The table's bar, and a column added from it.
  const cell = page.locator('.ed-prose table td').first()
  await cell.scrollIntoViewIfNeeded(); await cell.click(); await page.waitForTimeout(200)
  await page.screenshot({ path: `${OUT}/z-table-bar.png` })
  await page.getByRole('button', { name: 'Add a column to the right' }).click()
  await page.getByRole('button', { name: 'Add a row below' }).click()
  console.log('TABLE COLUMNS:', await page.locator('.ed-prose table tr').first().locator('th, td').count(), 'ROWS:', await page.locator('.ed-prose table tr').count())
  // A block chosen from its handle is tinted, not ringed.
  const para = page.locator('.ed-prose > p').first()
  await para.scrollIntoViewIfNeeded(); await para.hover(); await page.waitForTimeout(150)
  await page.locator('.ed-handle button').last().click(); await page.waitForTimeout(200)
  await page.screenshot({ path: `${OUT}/z-chosen.png` })
  await page.keyboard.press('Escape')
  const live = page.locator('.ed-live').first()
  await live.scrollIntoViewIfNeeded(); await live.click({ position: { x: 40, y: 60 } }); await page.waitForTimeout(200)
  await page.screenshot({ path: `${OUT}/z-roadmap-chosen.png` })
  await page.waitForTimeout(1500)
  console.log('FINAL:\n' + await body())
  console.log('ERRORS:', errors.join('\n') || 'none')
})
