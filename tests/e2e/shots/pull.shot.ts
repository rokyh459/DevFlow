import { mkdirSync } from 'node:fs'
import { test, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

// Photographs of the pull request window (SHOTS=1 OUT=<folder>), not a test.
test.skip(!process.env.SHOTS, 'only with SHOTS=1')
test('pull request window', async ({ blank: app, github, extensionId }) => {
  test.setTimeout(120_000)
  const { relay } = await seed(github)
  const ready = github.addPull('octo/relay', { title: 'V4', headRefName: 'v4', additions: 18361, deletions: 5391, changedFiles: 280, commits: { nodes: [{ commit: { statusCheckRollup: null } }] } })
  const waiting = github.addPull('octo/relay', { title: 'Retry with backoff', headRefName: 'retry', reviewDecision: 'REVIEW_REQUIRED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] } })
  const failing = github.addPull('octo/relay', { title: 'Sign the payloads', headRefName: 'sign', reviewDecision: 'CHANGES_REQUESTED', mergeable: 'CONFLICTING', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } })
  await signIn(app, extensionId)
  const out = process.env.OUT!
  mkdirSync(out, { recursive: true })
  for (const theme of ['light', 'dark']) for (const [name, n] of [['ready', ready.number], ['waiting', waiting.number], ['failing', failing.number]] as const) for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 900 })
    await app.evaluate(([id, n, theme]) => { location.hash = `#/projects/${id}/github?pr=${n}`; document.documentElement.dataset.theme = theme }, [relay.id, n, theme] as const)
    const win = app.getByRole('complementary', { name: 'Pull request details' }).last()
    await win.locator('.merge-box').waitFor()
    await app.waitForTimeout(1200)
    await win.screenshot({ path: `${out}/${name}-${theme}-${width}.png` })
  }
})
