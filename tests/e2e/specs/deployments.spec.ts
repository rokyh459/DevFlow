import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, settled, signIn, test } from '../support/fixtures'
import { go, MASTER, setUp } from '../support/passwords'
import { seed } from '../support/seed'
import type { FakeGitHub } from '../../support/fakeGitHub'

const window = (app: Page, name: string | RegExp) => app.getByRole('dialog', { name })
const pick = async (app: Page, dialog: string, field: string, option: string) => {
  await window(app, dialog).getByRole('combobox', { name: field }).click()
  await app.getByRole('option', { name: option }).click()
}
const add = async (app: Page, what: 'Place' | 'Deploy') => {
  await app.locator('.toolbar').getByRole('button', { name: 'Add', exact: true }).click()
  await app.getByRole('menuitem', { name: what }).click()
}
/** Photographs, wide and narrow, light and dark, only when asked for (OUT=<folder>). */
async function shot(app: Page, name: string) {
  if (!process.env.OUT) return
  mkdirSync(process.env.OUT, { recursive: true })
  for (const [size, width] of [['wide', 1280], ['narrow', 390]] as const) for (const scheme of ['light', 'dark'] as const) {
    await app.setViewportSize({ width, height: 900 }); await app.emulateMedia({ colorScheme: scheme }); await settled(app); await app.waitForTimeout(400)
    await app.screenshot({ path: `${process.env.OUT}/${name}-${size}-${scheme}.png` })
  }
  await app.setViewportSize({ width: 1280, height: 900 }); await app.emulateMedia({ colorScheme: 'light' })
}
test.slow() // the example projects take a while to make
/** The card keeps its height, whatever it has to say. */
const sameHeight = (app: Page) => expect.poll(() => app.evaluate(() => Math.round(document.querySelector('#root .deploy-side')?.getBoundingClientRect().height ?? 0))).toBe(314)
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

/** Relay's Deployments, with what GitHub knows of it. */
async function open(page: Page, github: FakeGitHub, extensionId: string) {
  await seed(github)
  github.deployments['octo/relay'] = {
    Production: [
      { id: 3, state: 'FAILURE', sha: 'c0ffee1'.padEnd(40, '0'), ref: 'main', at: ago(2), log: 'https://vercel.com/octo/relay/3' },
      { id: 2, state: 'ACTIVE', sha: 'b'.repeat(40), tag: 'v0.3.0', at: ago(30), site: 'https://relay.example.com' },
      { id: 1, state: 'INACTIVE', sha: 'a'.repeat(40), tag: 'v0.2.0', at: ago(400) },
    ],
    Preview: [{ id: 4, state: 'SUCCESS', sha: 'd'.repeat(40), ref: 'rel-7', at: ago(1) }],
  }
  await signIn(page, extensionId)
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Deployments' }).click()
}
async function addPlace(page: Page, name: string, url = '') {
  const form = window(page, 'New place')
  await form.getByLabel('Name').fill(name)
  await form.getByLabel('Address').fill(url)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form).toHaveCount(0)
}

test('where a project runs, what is live there, and what was deployed', async ({ blank: page, github, extensionId }) => {
  await open(page, github, extensionId)
  // Nothing yet: what GitHub has is offered, filled in.
  await expect(page.getByText('Nothing runs in Production yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Preview' })).toHaveCount(0)
  await shot(page, 'empty')
  await page.getByRole('button', { name: 'Add Production' }).click()
  const form = window(page, 'New place')
  await expect(form.getByLabel('Name')).toHaveValue('Relay')
  await expect(form.getByLabel('Branch')).toHaveValue('main')
  await expect(form.getByRole('combobox', { name: 'Platform' })).toContainText('Vercel')
  await form.getByLabel('Address').fill('https://me:secret@relay.example.com')
  await form.getByLabel('How to deploy').fill('Push to **main**.\n\n```sh\nvercel deploy --prod\n```')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form.getByText('This address has a password in it')).toBeVisible()
  await form.getByLabel('Address').fill('relay.example.com')
  await form.getByRole('button', { name: 'Add' }).click()

  const site = page.getByTestId('place').filter({ hasText: 'Relay' })
  await expect(site).toContainText('v0.3.0')
  await expect(site.getByRole('link', { name: 'relay.example.com' })).toHaveAttribute('href', 'https://relay.example.com')
  await expect(page.getByText('The last deploy of Relay failed')).toBeVisible()
  await expect(page.locator('.home-item').filter({ hasText: 'c0ffee1' }).last()).toContainText('Failed · main · vercel')
  // Its text lines up with the facts above, and the background goes past it.
  const how = site.getByRole('button', { name: 'How to deploy Relay' })
  const gap = await how.evaluate(b => {
    const text = document.createRange(); text.selectNodeContents(b)
    const at = text.getBoundingClientRect().left
    return [at - b.getBoundingClientRect().left, at - b.closest('.card')!.querySelector('dt')!.getBoundingClientRect().left]
  })
  expect(gap.map(Math.round)).toEqual([12, 0])
  await how.hover(); await shot(page, 'how')
  await how.click()
  await expect(site.getByText('vercel deploy --prod')).toBeVisible()

  // A second one, with a deploy written down by hand.
  await add(page, 'Place')
  await form.getByLabel('Name').fill('Worker')
  await form.getByLabel('Repo').fill('https://github.com/octo/worker')
  await pick(page, 'New place', 'Platform', 'Fly.io')
  await form.getByRole('button', { name: 'Add' }).click()
  await add(page, 'Deploy')
  await window(page, 'New deploy').getByLabel('Version').fill('2.0.1')
  await pick(page, 'New deploy', 'Place', 'Worker')
  await window(page, 'New deploy').getByLabel('Note').fill('Rolled out by hand')
  await window(page, 'New deploy').getByRole('button', { name: 'Add' }).click()
  await expect(page.getByTestId('place').filter({ hasText: 'Worker' })).toContainText('2.0.1')
  await expect(page.getByTestId('place').filter({ hasText: 'Worker' }).getByRole('link', { name: 'octo/worker' })).toBeVisible()
  await expect(page.locator('.home-item').filter({ hasText: '2.0.1' })).toContainText('Succeeded · Worker · You · Rolled out by hand')
  await shot(page, 'production')

  await page.getByRole('button', { name: 'Actions of Worker' }).click()
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click()
  await expect(page.getByTestId('place')).toHaveCount(1)
  await expect(page.getByText('2.0.1', { exact: true })).toHaveCount(0)
})

test('the chosen environment stays after a reload, and one in use can’t be removed', async ({ blank: page, github, extensionId }) => {
  await open(page, github, extensionId)
  await page.getByRole('button', { name: 'Add a place' }).click()
  await addPlace(page, 'Website')
  await page.getByRole('group', { name: 'Environment', exact: true }).getByRole('button', { name: 'Staging' }).click()
  await expect(page.getByText('Nothing runs in Staging yet')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Nothing runs in Staging yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Preview' })).toBeVisible()

  // One that something runs in can't be removed.
  await page.getByRole('button', { name: 'Edit the environments' }).click()
  await expect(window(page, 'Environments').getByText('In use')).toBeVisible()
  await window(page, 'Environments').getByRole('button', { name: 'Remove Development' }).click()
  await window(page, 'Environments').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('group', { name: 'Environment', exact: true }).getByRole('button')).toHaveText([/^Staging/, /^Production/])
})

test('an address that stops answering is said, with since when', async ({ blank: page, github, extensionId }) => {
  let status = 503
  await page.context().route('https://shop.example/**', r => r.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  // Chrome's own question can't be answered here: DevFlow may ask any address once it was asked for.
  await page.addInitScript(() => { let may = false; Object.assign(chrome.permissions, { contains: async () => may, request: async () => (may = true) }) })
  // In a network of its own (AGENTS.md, Commands) Chrome says it is offline, and then no address is asked.
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => true }))
  await open(page, github, extensionId)
  await page.getByRole('button', { name: 'Add a place' }).click()
  await addPlace(page, 'Shop', 'shop.example')
  const shop = page.getByTestId('place')
  await shop.getByRole('button', { name: 'Check' }).click()
  await expect(shop).toContainText('Error 503')
  await expect(page.getByText('Shop doesn’t answer')).toBeVisible()
  await shot(page, 'down')
  status = 200
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Overview' }).click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Deployments' }).click()
  await shop.getByRole('button', { name: 'Check' }).or(shop.getByText('Answers')).first().waitFor()
  await expect(shop).toContainText('Answers')
  await expect(page.getByText('Shop doesn’t answer')).toHaveCount(0)
})

test('the credentials of the chosen environment are there once Passwords is open', async ({ blank: page, github, extensionId }) => {
  await open(page, github, extensionId)
  const tab = new URL(page.url()).hash.slice(2)
  // Without a master password it starts with one, here.
  await expect(page.getByRole('button', { name: 'Set a master password' })).toBeVisible()
  await sameHeight(page)
  await shot(page, 'credentials-new')
  await setUp(page)
  // It was a tab of its own: a link to that opens this one.
  await go(page, tab.replace('deployments', 'credentials'))
  await expect(page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Credentials' })).toHaveCount(0)
  await expect(page.getByText('No credentials yet')).toBeVisible()
  await sameHeight(page)
  await shot(page, 'credentials-none')
  await page.locator('.pw').getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Key', exact: true }).click()
  await window(page, 'New key').getByLabel('Name', { exact: true }).fill('STRIPE_SECRET_KEY')
  await window(page, 'New key').getByLabel('Production', { exact: true }).fill('sk_live_1')
  await window(page, 'New key').getByRole('button', { name: 'Save' }).click()
  await go(page, `${tab}?env=production`)
  const key = page.getByTestId('key-row')
  await expect(key).not.toContainText('sk_live')
  await key.getByRole('button', { name: 'Show STRIPE_SECRET_KEY' }).click()
  await expect(key).toContainText('sk_live_1')
  await page.getByRole('group', { name: 'Environment', exact: true }).getByRole('button', { name: 'Staging' }).click()
  await expect(page.getByText('No credentials in Staging yet')).toBeVisible()
  await expect(key).toHaveCount(0)
  await shot(page, 'credentials')

  // Locked, the rest of the tab stays.
  await page.keyboard.press('Alt+l')
  await expect(page.getByText('Locked', { exact: true })).toBeVisible()
  await expect(page.getByText('Nothing runs in Staging yet')).toBeVisible()
  await expect(key).toHaveCount(0)
  await sameHeight(page)
  await shot(page, 'locked')
  // Any environment can be removed without the password. One that a credential is in comes back once it is open.
  await page.getByRole('button', { name: 'Edit the environments' }).click()
  const edit = window(page, 'Environments'), envs = page.getByRole('group', { name: 'Environment', exact: true }).getByRole('button')
  await edit.getByRole('button', { name: 'Remove Development' }).click()
  await edit.getByRole('button', { name: 'Remove Production' }).click()
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(edit).toHaveCount(0)
  await expect(envs).toHaveText([/^Staging/])
  await page.getByRole('button', { name: 'Unlock' }).click()
  await window(page, 'Unlock Passwords').getByLabel('Master password').fill(MASTER)
  await window(page, 'Unlock Passwords').getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByText('Production is back')).toBeVisible()
  await expect(envs).toHaveText([/^Staging/, /^Production/])
  await envs.last().click()
  await expect(key).toBeVisible()
})
