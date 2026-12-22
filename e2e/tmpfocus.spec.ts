import { test } from './fixtures'
for (const [wait, panel] of [[0, false], [1, false], [2, false], [3, false]] as const) test(`focus ${wait} ${panel}`, async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await page.getByLabel('Name of the new doc').fill('Shop')
  await page.getByRole('button', { name: /^Template:/ }).click(); await page.waitForTimeout(500); await page.locator('[data-template="blank"]').click()
  await page.getByRole('button', { name: 'Create doc' }).click()
  const p = page.locator('#root .ProseMirror > p').last()
  await p.click()
  await page.keyboard.type('/erd', { delay: 40 }); await page.waitForTimeout(300); await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Start from an example' }).click(); await page.waitForTimeout(800)
  const code = page.locator('.erd-page .cm-content')
  await code.click(); await page.keyboard.press('Control+End'); await page.keyboard.type('tags {\n  id uuid pk')
  await page.getByRole('button', { name: 'Minimize into the doc' }).click(); await page.waitForTimeout(700)
  if (panel) {
    const canvas = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
    await page.mouse.dblclick(canvas.x + 30, canvas.y + canvas.height - 70)
    await page.locator('.erd-side').getByLabel('Name of the table').fill('extra'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200)
  }
  const st = () => page.evaluate(() => { const h = document.querySelector('#root .doc-edit-host') as any, r = h.shadowRoot, pm = r.querySelector('.ProseMirror'), d = document.getSelection()!, g = (d as any).getComposedRanges?.({ shadowRoots: [r] })[0]; const n = (x: any) => x && (x.nodeName + '.' + (x.className ?? x.textContent)); return [pm.editor.state.selection.from, 'doc:' + n(d.anchorNode), 'comp:' + n(g?.startContainer), 'ce:' + g?.startContainer?.isContentEditable, 'act:' + r.activeElement?.className.slice(0, 12), JSON.stringify(pm.innerText)].join(' ') })
  if (wait === 1) { await page.locator('.erd-page').getByRole('button', { name: 'Diagram', exact: true }).click(); await page.waitForTimeout(400) }
  if (wait === 2) await page.evaluate(() => { document.getSelection()!.removeAllRanges(); (document.activeElement as any)?.blur() })
  if (wait === 3) { await page.getByRole('button', { name: 'Full screen' }).click(); await page.waitForTimeout(300); await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(500) }
  const out = [await st()]
  await p.click(); await page.waitForTimeout(200); out.push(await st())
  await page.keyboard.press('a'); await page.waitForTimeout(100); out.push(await st())
  await page.locator('#root .ed-header textarea, #root .ed-header input').first().click(); await p.click(); await page.waitForTimeout(100); await page.keyboard.press('b'); await page.waitForTimeout(100); out.push(await st())
  console.log(wait, '\n  ' + out.join('\n  '))
})
