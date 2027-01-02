import { test, expect } from '../support/fixtures'

const NEXT = `Do this on the home PC, not the work PC.

1. Run \`gh auth status\`. The active account must be able to open the private \`untitled-app\` (\`someone/untitled-app\`). If not, ask the person to run it.
2. Clone it
3. Install
4. Test`

test('a card shows the start of a long handoff in whole lines, and opens all of it', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Handoff' }).click()
  await app.getByRole('button', { name: 'Write a handoff' }).click()
  const form = app.getByRole('dialog', { name: 'Write a handoff' })
  await form.getByLabel('Next').fill(NEXT)
  await form.getByLabel('Watch out').fill('- Never push or merge `dev` or `main` to `devflow`: it is public, and that would publish all the private work in it.\n- Second')
  await form.getByLabel('Already done').fill('- Decided on 27 December 2026: `someone/untitled-app` (private) is the main one.\n- Moved')
  await form.getByRole('button', { name: 'Hand off' }).click()
  const card = app.locator('.handoff')
  await expect(card.locator('.handoff-lead')).toHaveText('Do this on the home PC, not the work PC.')
  await expect(card.locator('.handoff-next .handoff-line')).toHaveText([/^1\.Run gh auth status/, '2.Clone it'])
  await expect(card.locator('.handoff-more')).toHaveText(['+2 more', '+1 more', '+1 more'])
  // Every text ends with a whole line.
  for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 900 })
    const parts = await card.locator('.handoff-words').evaluateAll(all => all.map(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)))
    for (const lines of parts) expect(Math.abs(lines - Math.round(lines))).toBeLessThan(0.06)
    if (process.env.SHOTS_DIR) await card.screenshot({ path: `${process.env.SHOTS_DIR}/handoff-${width}.png` })
  }
  await app.getByRole('button', { name: 'Open the handoff about The whole project' }).click({ position: { x: 5, y: 60 } })
  await expect(app.getByRole('dialog', { name: 'Handoff' }).getByText('Install')).toBeVisible()
})
