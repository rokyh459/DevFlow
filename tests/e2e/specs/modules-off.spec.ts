import { mkdirSync } from 'node:fs'
import { expect } from '@playwright/test'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** With LOOK=<dir> it also takes pictures. */
const LOOK = process.env.LOOK

test('projects, tasks and all the rest can be off: every page still opens, and all comes back', async ({ blank: app, github, extensionId }) => {
  test.slow()
  await app.setViewportSize({ width: 1440, height: 900 })
  await seed(github)
  await signIn(app, extensionId)
  const broke: string[] = []
  app.on('pageerror', e => broke.push(e.message))
  const go = (path: string) => app.evaluate(h => { location.hash = `#/${h}` }, path)
  const look = async (name: string) => { if (!LOOK) return; mkdirSync(LOOK, { recursive: true }); await expect.poll(() => app.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.timeline instanceof DocumentTimeline && a.effect?.getTiming().iterations !== Infinity).length)).toBe(0); await app.waitForTimeout(300); await app.screenshot({ path: `${LOOK}/${name}.png` }) }
  const side = app.getByRole('complementary', { name: 'Sidebar' }), main = app.getByRole('main')
  const flip = async (name: string, on: boolean) => {
    await go('settings/modules')
    const it = app.getByRole('switch', { name, exact: true })
    await it.click()
    const also = app.getByRole('button', { name: /^Turn off/ })
    // It asks first when others go with it.
    const ends = app.locator('input[role=switch]:not(:checked)').and(it)
    if (!on) { await expect(also.or(ends).first()).toBeVisible(); if (await also.isVisible()) await also.click() }
    await expect(it).toBeChecked({ checked: on })
    // Only Settings itself is still open.
    await expect(app.locator('.win:not(:has(.set-window))')).toHaveCount(0)
  }
  const heading = (name: string) => expect(app.getByRole('heading', { level: 1, name })).toBeVisible()

  await go('home')
  await expect(app.getByText('Finished in 7 days')).toBeVisible()
  const project = await side.locator('a[href^="#/projects/"]').first().getAttribute('href')
  await look('all-on')

  // Without tasks a project still has its page, and nothing counts them.
  await flip('Tasks', false)
  await go('home')
  await heading('Home')
  await expect(app.getByText('Finished in 7 days')).toHaveCount(0)
  await expect(app.getByRole('button', { name: 'New task' })).toHaveCount(0)
  await expect(side.getByRole('link', { name: /^Tasks/ })).toHaveCount(0)
  await look('home-no-tasks')
  await go(project!.slice(2))
  await expect(main.getByRole('link', { name: 'Overview' })).toBeVisible()
  await expect(main.getByRole('link', { name: /^(Tasks|Roadmap)/ })).toHaveCount(0)
  await look('project-no-tasks')
  await go('projects')
  await heading('Projects')
  await look('projects-no-tasks')
  await flip('Tasks', true)

  // Without projects their tasks are still there, only not by project.
  await flip('Projects', false)
  await go('home')
  await expect(app.getByText('Finished in 7 days')).toBeVisible()
  await look('home-no-projects')
  await expect(side.locator('a[href^="#/projects"]')).toHaveCount(0)
  await go('inbox')
  await heading('Tasks')
  await expect(app.getByRole('group', { name: 'Show', exact: true }).or(app.getByRole('radiogroup', { name: 'Show', exact: true })).getByText('No project')).toHaveCount(0)
  await look('tasks-no-projects')
  await expect(main.getByText('Unsorted')).toHaveCount(0)
  await main.getByRole('button', { name: 'Open Write the quick start' }).click()
  await expect(app.locator('.win[aria-label="Task details"]').getByRole('heading', { name: 'Write the quick start' }).or(app.locator('.win[aria-label="Task details"]').getByText('Write the quick start')).first()).toBeVisible()
  await look('task-no-projects')
  await app.keyboard.press('Escape')
  await expect(app.locator('.win')).toHaveCount(0)
  await go(project!.slice(2))
  await expect(app.getByText('Projects is turned off').or(app.getByText('Projects are turned off'))).toBeVisible()

  // Without either, and then with nothing.
  await flip('Tasks', false)
  await go('home')
  await heading('Home')
  await look('home-neither')
  for (const name of ['Expenses', 'Notes', 'Docs', 'Snippets', 'Skills', 'Routine', 'GitHub', 'Google', 'Data', 'API requests', 'AI agents']) await flip(name, false)
  await look('modules-none')
  await go('home')
  await expect(app.getByText('Make this page yours')).toBeVisible()
  await look('home-nothing')
  for (const path of ['activity', 'trash', 'approvals', 'notifications', 'settings/shortcuts', 'settings/storage', 'settings/notifications']) { await go(path); await expect(main).not.toBeEmpty() }
  await app.reload()
  await expect(app.getByRole('heading', { level: 1 }).first()).toBeVisible()

  // One click brings back everything.
  await go('settings/modules')
  await app.getByText('Everything', { exact: true }).last().click()
  await expect(app.getByRole('radio', { name: /^Everything/ })).toBeChecked()
  await expect(app.getByRole('switch', { name: 'Projects', exact: true })).toBeChecked()
  await go('home')
  await expect(app.getByText('Finished in 7 days')).toBeVisible()
  await expect(side.locator(`a[href="${project}"]`)).toBeVisible()
  expect(broke).toEqual([])
})
