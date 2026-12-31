import { seed } from '../support/seed'
import { expect, settled, signIn, test } from '../support/fixtures'

test('a failed job becomes a task, once', async ({ blank: page, github, extensionId }) => {
  const html = 'https://github.com/x/actions', when = { started_at: '2026-12-20T10:00:00Z', completed_at: '2026-12-20T10:01:00Z' }
  const run = { id: 77, name: 'Tests', display_title: 'Retry deliveries', workflow_id: 1, head_branch: 'main', head_sha: 'abcdef1234567890', event: 'push', status: 'completed', conclusion: 'failure', run_number: 12, run_started_at: when.started_at, updated_at: when.completed_at, html_url: `${html}/77`, pull_requests: [] }
  const job = (id: number, name: string, conclusion: string) => ({ id, name, status: 'completed', conclusion, html_url: `${html}/job/${id}`, ...when, steps: [{ number: 1, name: `Run ${name}`, status: 'completed', conclusion, ...when }] })
  await page.route(/\/actions\/runs\/77$/, r => r.fulfill({ json: run }))
  await page.route(/\/actions\/runs\/77\/jobs/, r => r.fulfill({ json: { total_count: 2, jobs: [job(1, 'lint', 'success'), job(2, 'unit', 'failure')] } }))
  await page.route(/\/actions\/runs\/77\/artifacts/, r => r.fulfill({ json: { total_count: 0, artifacts: [] } }))
  await page.route(/\/actions\/jobs\/\d+\/logs/, r => r.fulfill({ contentType: 'text/plain', body: '2026-12-20T10:00:01.0Z expected 1, got 2\n2026-12-20T10:00:02.0Z ##[error]Exit code 1\n2026-12-20T10:00:03.0Z Post job cleanup' }))
  await seed(github); await signIn(page, extensionId)
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await page.getByRole('navigation', { name: 'Project' }).waitFor()
  await page.evaluate(() => { location.hash = `${location.hash.split('?')[0]}?run=77` })
  await expect(page.getByText('Exit code 1')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Make a task from/ })).toHaveCount(1)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/ci-run.png` })
  await page.getByRole('button', { name: 'Make a task from unit' }).click()
  const form = page.getByRole('dialog', { name: 'Make a task' })
  await expect(form.getByLabel('Title')).toHaveValue('Fix unit on main')
  await expect(form.getByLabel('Description')).toHaveValue(/expected 1, got 2\nError: Exit code 1\n```$/)
  await settled(page)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/ci-form.png` })
  await form.getByRole('button', { name: 'Make task' }).click()
  await expect(page.getByRole('complementary', { name: 'Task details' })).toContainText('expected 1, got 2')
  await page.evaluate(() => { location.hash = `${location.hash.split('?')[0]}?run=77` })
  await expect(page.getByRole('button', { name: 'Open its task' })).toBeVisible()
})
