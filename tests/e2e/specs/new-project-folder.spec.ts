import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'

/** The folder a project can be given while it is made, with the real helper. */
test('a new project gets its code folder in the form, and one that isn’t there is said before it is made', async ({ page, home }) => {
  await page.evaluate(() => { location.hash = '#/projects' })
  await page.getByRole('button', { name: 'New project' }).first().click()
  const form = page.getByRole('dialog', { name: 'New project' }), folder = form.getByLabel('Code folder')
  await form.getByRole('radio', { name: /No repo yet/ }).check()
  await form.getByLabel('Name').fill('Plain')
  await shot(page, 'new-project')
  await folder.fill(join(home, 'code/gone'))
  await form.getByRole('button', { name: 'Create project' }).click()
  await expect(form).toContainText('There is no folder')
  await shot(page, 'new-project-wrong')

  await folder.fill('')
  await form.getByRole('button', { name: 'Choose folder' }).click()
  const picker = page.getByRole('dialog', { name: 'Code folder' })
  await picker.getByRole('button', { name: /^code/ }).click()
  await picker.getByRole('button', { name: /^plain/ }).click()
  await shot(page, 'new-project-picker')
  await picker.getByRole('button', { name: 'Choose plain' }).click()
  await expect(picker).toHaveCount(0)
  await expect(folder).toHaveValue(join(home, 'code/plain'))
  await expect(form).not.toContainText('There is no folder')
  await shot(page, 'new-project-chosen')
  await form.getByRole('button', { name: 'Create project' }).click()
  await expect(form).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await expect(page.locator('.folder-card')).toContainText('plain')
})
