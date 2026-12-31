import { test, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

// What a reload shows, frame by frame (SHOTS=1), not a test: nothing that was on screen may go missing on the way.
test.skip(!process.env.SHOTS, 'only with SHOTS=1')
test('reload frames', async ({ blank: app, github, extensionId }) => {
  test.setTimeout(120_000)
  const { relay } = await seed(github)
  await signIn(app, extensionId)
  await app.evaluate(id => { location.hash = `#/projects/${id}/tasks` }, relay.id)
  await app.waitForTimeout(2500)
  const probe = () => {
    const out: string[] = []; (window as any).__frames = out
    const t0 = performance.now()
    const look = () => {
      const shot = document.getElementById('snapshot'), top = shot ?? document.getElementById('root')
      const links = top?.querySelectorAll('.sidebar .nav-link').length ?? 0
      const rows = top?.querySelectorAll('.main-inner .row').length ?? 0
      const fonts = document.fonts.check('16px "Outfit Variable"') ? 'fonts' : 'NO FONTS'
      const line = `${document.documentElement.style.visibility === 'hidden' ? 'HIDDEN ' : ''}${shot ? 'snapshot' : 'app'} sidebar=${links} rows=${rows} ${fonts}`
      if (out.at(-1)?.replace(/^\d+ms /, '') !== line) out.push(`${Math.round(performance.now() - t0)}ms ${line}`)
      if (performance.now() - t0 < 4000) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  await app.addInitScript(probe)
  for (let i = 0; i < 3; i++) {
    await app.reload()
    await app.waitForTimeout(4500)
    console.log(`reload ${i + 1}\n  ` + (await app.evaluate(() => (window as any).__frames as string[])).join('\n  '))
  }
  // A new tab, on another page: no snapshot of it, so the sidebar frame.
  const tab = await app.context().newPage()
  await tab.addInitScript(probe)
  await tab.goto(`chrome-extension://${extensionId}/index.html#/snippets`)
  await tab.waitForTimeout(4500)
  console.log('new tab\n  ' + (await tab.evaluate(() => (window as any).__frames as string[] | undefined) ?? ['(no frames)']).join('\n  '))
})
