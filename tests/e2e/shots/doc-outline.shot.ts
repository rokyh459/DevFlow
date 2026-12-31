import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: "On this page" beside a doc, at the top, after a click, hovered and reached by keyboard. SHOTS=1 OUT=<dir> npx playwright test doc-outline */
const OUT = process.env.OUT ?? 'build/test-results/doc-outline'

test('doc outline', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1800, height: 800 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const para = Array(6).fill('Every delivery is kept until the endpoint answers, and tried again with a longer wait each time.').join('\n\n')
  const body = [['##', 'Goal'], ['##', 'Scope'], ['###', 'What is in'], ['###', 'What can wait until the second release'], ['##', 'Roadmap'], ['##', 'Open questions']].map(([h, t]) => `${h} ${t}\n\n${para}`).join('\n\n')
  const id = await page.evaluate(body => new Promise<string>((ok, no) => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => {
      const s = r.result.transaction('docs', 'readwrite').objectStore('docs'), q = s.getAll()
      q.onsuccess = () => { const d = q.result.find((x: any) => x.format === 'md'); const w = s.put({ ...d, body }); w.onsuccess = () => ok(d.id); w.onerror = () => no(w.error) }
    }
  }), body)
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs/${id}`)
    await page.reload()
    const toc = page.locator('.toc')
    await toc.waitFor() // its column only shows where there is room
    await toc.locator('.toc-dot[cy]').waitFor({ state: 'attached' })
    const shot = async (name: string) => {
      // The line eases to its place: done when the dot has stood still for a while.
      await toc.evaluate(n => new Promise<void>(ok => {
        let was = '', same = 0
        const look = () => { const now = n.querySelector('.toc-dot')!.getAttribute('cy')!; same = now === was ? same + 1 : 0; was = now; if (same > 20) ok(); else requestAnimationFrame(look) }
        look()
      }))
      const b = (await toc.boundingBox())!
      await page.screenshot({ path: `${OUT}/${theme}-${name}.png`, clip: { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 } })
    }
    await shot('top')
    await toc.getByRole('link', { name: 'Goal' }).click()
    await page.mouse.move(600, 400)
    // The click's own smooth scroll first, or it would undo this one.
    await page.evaluate(() => new Promise<void>(ok => { let t = setTimeout(ok, 300); addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(ok, 300) }, true) }))
    await page.mouse.wheel(0, 1500)
    await toc.locator('[aria-current=location]').filter({ hasNotText: 'Goal' }).waitFor()
    await page.keyboard.press('Shift')
    await shot('clicked-then-scrolled')
    console.log(theme, 'list and its column (content, box):', await toc.evaluate(n => [n, n.parentElement!].map(e => `${e.scrollHeight}/${e.clientHeight}`).join(' ')))
    console.log(theme, 'focus left in the list:', await toc.evaluate(n => n.contains((n.getRootNode() as ShadowRoot).activeElement)))
    await toc.getByRole('link', { name: 'Roadmap' }).hover()
    await shot('hover')
    await toc.getByRole('link', { name: 'Scope' }).focus()
    await page.keyboard.press('Tab')
    await shot('keyboard')
    await page.screenshot({ path: `${OUT}/${theme}-page.png` })
  }
})
