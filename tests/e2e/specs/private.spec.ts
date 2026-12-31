import { test, expect, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

const kept = () => JSON.stringify([{ ...sessionStorage }, { ...localStorage }])

test('a private part of a page isn’t in the picture kept for a reload', async ({ blank: page, github, extensionId }) => {
  await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  // What a page would mark, put on the page as it is.
  await page.evaluate(() => {
    const add = (name: string, hidden: boolean) => {
      const box = document.createElement('section'), input = document.createElement('input')
      if (hidden) box.dataset.private = ''
      box.setAttribute('aria-label', `${name} label`)
      input.setAttribute('value', `${name} value`)
      box.append(`${name} text`, input)
      document.querySelector('.main-inner')!.append(box)
    }
    add('open', false)
    add('hush', true)
  })
  // Read in the page that comes next, before anything there writes over it.
  await page.addInitScript(`window.__kept = (${kept})()`)
  await page.reload()
  const text = await page.evaluate(() => (window as unknown as { __kept: string }).__kept)
  for (const what of ['text', 'value', 'label']) expect(text).toContain(`open ${what}`)
  expect(text).not.toContain('hush')
})

test('what is typed in a private part of the popup isn’t kept', async ({ blank: app, github, context, extensionId }) => {
  await seed(github)
  await signIn(app, extensionId)
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html`)
  await expect(popup.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await popup.evaluate(() => {
    for (const name of ['open', 'hush']) {
      const box = document.createElement('div'), input = document.createElement('input')
      if (name === 'hush') box.dataset.private = ''
      input.setAttribute('aria-label', name)
      box.append(input)
      document.querySelector('.main-inner')!.append(box)
    }
  })
  for (const name of ['open', 'hush']) await popup.getByRole('textbox', { name, exact: true }).fill(`${name}-typed`)
  await expect.poll(() => popup.evaluate(kept)).toContain('open-typed')
  expect(await popup.evaluate(kept)).not.toContain('hush-typed')
})
