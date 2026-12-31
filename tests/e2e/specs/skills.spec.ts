import type { Page } from '@playwright/test'
import type { FakeGitHub } from '../../support/fakeGitHub'
import { expect, signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

const md = (name: string, use: string) => `---\nname: ${name}\ndescription: Does ${name}. Use when ${use}.\n---\n\n# ${name}\n\nSee [more](references/more.md).\n`

/** One with everything a skill's text has, to look at. */
const full = `---
name: design-system
description: Give a web project one design system (tokens for colour, spacing, type and motion) and review its UI by the tips that go with it. Use when starting a site's or app's styles, adding dark or light mode, or when a UI looks messy, boring or generic.
---

# Design system

Every web project gets the same system: a few CSS files that hold every value,
and the tips that say how to use them.

Files next to this one:

| File | What it is |
|---|---|
| \`tips.md\` | **The rules.** Order of work, hierarchy, spacing, text, colour, depth, cards, dashboards, landing pages |
| \`files/styles/tokens.css\` | Every value as a variable: greys and one accent in OKLCH, light and dark from one set |

## Steps

1. Copy the files.
   - Keep their names
   - Leave \`tokens.css\` first
2. Run the check:

\`\`\`bash
python3 check.py --all "src/**/*.css"  # every value is a token
\`\`\`

> Change a value in one place only.

### After that

Read the page as a **stranger** would.
`

const shot = async (app: Page, name: string) => { if (process.env.OUT) { await app.waitForTimeout(500); await app.screenshot({ path: `${process.env.OUT}/${name}.png` }) } }

/** Signed in, with a skills repo connected through its window. */
async function connected(app: Page, id: string, github: FakeGitHub) {
  await seed(github)
  github.addRepo('octo/skills', { files: { 'skills/lint/SKILL.md': md('lint', 'code is checked'), 'skills/lint/references/more.md': '# More\n\nAll of it.\n', 'skills/design-system/SKILL.md': full, 'skills/design-system/tips.md': '# Tips', 'skills/design-system/check.py': 'print(1)', 'skills/design-system/files/styles/tokens.css': ':root {}', 'skills/design-system/files/styles/base.css': 'body {}', 'skills/plan/SKILL.md': md('plan', 'work is planned') } })
  github.push('octo/skills', { 'skills/draft/SKILL.md': md('draft', 'something is new') }, 'try one', 'next')
  await app.setViewportSize({ width: 1440, height: 900 })
  await signIn(app, id)
  await app.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await app.getByRole('link', { name: 'Skills', exact: true }).click()
  await shot(app, 'empty')
  await app.getByRole('button', { name: 'Connect repo' }).click()
  const connect = app.getByRole('dialog', { name: 'Connect a skills repo' })
  await shot(app, 'connect')
  await connect.getByRole('button', { name: 'Not in the list?' }).click()
  await connect.getByPlaceholder('owner/name or a GitHub address').fill('octo/skills')
  await connect.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(app.locator('.skill-row')).toHaveCount(3)
}

test('skills are found by search and filters, shown three ways, and read with their folders', async ({ blank: app, extensionId, github }) => {
  await connected(app, extensionId, github)
  await shot(app, 'list')
  await app.getByRole('searchbox', { name: 'Search' }).fill('planned')
  await expect(app.locator('.skill-row')).toHaveCount(1)
  await app.getByRole('searchbox', { name: 'Search' }).fill('')
  await expect(app.locator('.skill-row')).toHaveCount(3)
  // The filters say what is there, and the view stays as it was picked.
  await app.getByRole('combobox', { name: 'Filter by Has' }).click()
  await app.getByRole('option', { name: /Only SKILL.md/ }).click()
  await app.keyboard.press('Escape')
  await expect(app.locator('.skill-row')).toHaveText([/plan/])
  await app.getByRole('button', { name: 'Clear all' }).click()
  const views = app.getByRole('group', { name: 'View' })
  await views.getByRole('button', { name: 'Table' }).click()
  await expect(app.getByRole('table', { name: 'Skills' }).locator('tbody tr')).toHaveCount(3)
  await shot(app, 'table')
  await views.getByRole('button', { name: 'Cards' }).click()
  await expect(app.locator('.skill-card')).toHaveCount(3)
  await expect(views.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true')
  // The mark slides to the view that is on.
  await expect.poll(async () => Math.round((await views.locator('.segmented-pill').boundingBox())!.x - (await views.getByRole('button', { name: 'Cards' }).boundingBox())!.x)).toBe(0)
  await shot(app, 'cards')
  await app.getByRole('link', { name: 'design-system', exact: true }).click()
  await expect(app.getByRole('tree').getByRole('treeitem')).toHaveText(['files', 'styles', 'base.css', 'tokens.css', 'check.py', 'SKILL.md', 'tips.md'])
  await shot(app, 'document')
  await app.emulateMedia({ colorScheme: 'dark' })
  await app.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await shot(app, 'document-dark')
})

test('a skill is added to a project with a pull request, once', async ({ blank: app, extensionId, github }) => {
  await connected(app, extensionId, github)
  await app.getByRole('link', { name: 'lint', exact: true }).click()
  await expect(app.getByText('Not in any project yet.')).toBeVisible()
  await shot(app, 'detail')
  await app.getByRole('link', { name: 'more', exact: true }).click()
  await expect(app.getByText('All of it.')).toBeVisible()

  await app.getByRole('button', { name: 'Add to project' }).click()
  const add = app.getByRole('dialog', { name: 'Add lint to a project' })
  await add.getByRole('combobox', { name: 'Project' }).or(add.getByRole('button', { name: 'Project' })).first().click()
  await app.getByRole('option', { name: /Relay/ }).click()
  await shot(app, 'add')
  await add.getByRole('button', { name: 'Open a pull request' }).click()
  await expect(add).toHaveCount(0)
  expect(github.repos.get('octo/relay')!.pulls[0]).toMatchObject({ title: 'Add the lint skill' })
  const use = app.locator('.skill-use')
  await expect(use).toContainText('Merge it to add the skill.')
  await shot(app, 'added')
  // One that waits to be merged isn't asked for twice.
  await app.getByRole('button', { name: 'Add to project' }).click()
  await add.getByRole('combobox', { name: 'Project' }).or(add.getByRole('button', { name: 'Project' })).first().click()
  await expect(app.getByRole('option', { name: /Relay/ })).toBeDisabled()
  await app.keyboard.press('Escape')
  await add.getByRole('button', { name: 'Cancel' }).click()
  await use.getByRole('button', { name: 'Merge…' }).click()
  const merge = app.getByRole('dialog', { name: /^Merge #\d+ into main/ })
  await expect(merge).toContainText('Add the lint skill')
  await expect(merge.getByRole('radio', { name: 'Squash into one commit' })).toBeChecked()
  await expect(merge.getByRole('button', { name: 'Merge', exact: true })).toBeEnabled()
  await shot(app, 'merge')
  if (process.env.OUT) {
    await app.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await app.setViewportSize({ width: 420, height: 800 })
    await shot(app, 'merge-dark-narrow')
    await app.setViewportSize({ width: 1440, height: 900 })
    await app.evaluate(() => { delete document.documentElement.dataset.theme })
  }
  await merge.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(merge).toHaveCount(0)
  expect(github.repos.get('octo/relay')!.pulls[0]).toMatchObject({ state: 'MERGED' })
  await expect(use).toContainText('Up to date')
  await expect(use.getByRole('button', { name: 'Merge…' })).toHaveCount(0)

  // The skill changes in its repo: the copy is behind until its update is merged, here from the list.
  github.push('octo/skills', { 'skills/lint/SKILL.md': `${md('lint', 'code is checked')}\nMore.\n` })
  await app.getByRole('link', { name: 'Skills', exact: true }).first().click()
  await app.getByRole('button', { name: 'Reload' }).click()
  await app.getByRole('link', { name: 'lint', exact: true }).click()
  await use.getByRole('button', { name: 'Update' }).click()
  await expect(use).toContainText('Merge it to update.')
  await shot(app, 'use')
  await app.setViewportSize({ width: 420, height: 800 })
  await shot(app, 'narrow')
  await app.setViewportSize({ width: 1440, height: 900 })
  await app.getByRole('link', { name: 'Skills', exact: true }).first().click()
  const waiting = app.locator('.skill-behind')
  await expect(waiting).toContainText('Update the lint skill')
  await shot(app, 'waiting')
  await waiting.getByRole('button', { name: 'Merge…' }).click()
  await merge.getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(waiting).toHaveCount(0)
})

test('skills come from the branch that is picked', async ({ blank: app, extensionId, github }) => {
  await connected(app, extensionId, github)
  await app.getByRole('combobox', { name: 'Branch of octo/skills' }).click()
  await shot(app, 'branches')
  await app.getByRole('option', { name: 'next' }).click()
  await expect(app.locator('.skill-row')).toHaveCount(4)
  await app.getByRole('link', { name: 'draft', exact: true }).click()
  await expect(app.getByRole('heading', { name: 'draft', level: 1 }).first()).toBeVisible()
  await shot(app, 'branch-skill')
  // Back on the default branch it isn't there, and the way back is.
  const pick = app.getByRole('combobox', { name: 'Branch of octo/skills' })
  await pick.click()
  await app.getByRole('option', { name: /main/ }).click()
  await expect(app.getByText('No skill called draft on main in octo/skills.')).toBeVisible()
  await pick.click()
  await app.getByRole('option', { name: 'next' }).click()
  await expect(app.getByRole('tree')).toBeVisible()
})
