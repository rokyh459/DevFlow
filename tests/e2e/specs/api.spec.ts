import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'
import { at, onApiPage, seen } from '../support/apiPage'

onApiPage()

test('a pasted cURL command is sent, saved without its secret, and sent again after a reload', async ({ page }) => {
  await shot(page, 'api-empty')
  const address = page.getByLabel('Address')
  await address.evaluate((el, text) => { const data = new DataTransfer(); data.setData('text', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })) },
    `curl 'http://${at}/orders?full=1' -H 'Authorization: Bearer hush-hush' -H 'Content-Type: application/json' --data-raw '{"sku":"A-1"}'`)
  await expect(address).toHaveValue(`http://${at}/orders?full=1`)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const answer = page.getByRole('region', { name: 'Answer' })
  await expect(answer).toContainText('201'); await expect(answer.locator('pre')).toContainText('"sku": "A-1"')
  expect(seen.map(s => [s.method, s.url, s.auth, JSON.parse(s.body)])).toEqual([['POST', '/orders?full=1', 'Bearer hush-hush', { sku: 'A-1' }]])

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Save request' })
  await form.getByLabel('Name').fill('Create an order')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Create an order' })).toBeVisible()
  await expect(page.getByText(/kept on this computer as/)).toBeVisible()
  // What the backup gets has the variable's name, and nothing kept in the browser has the token in the clear.
  const saved = await page.evaluate(async () => ({
    record: await new Promise<any>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('requests').objectStore('requests').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } } }),
    local: JSON.stringify(await chrome.storage.local.get(null)),
  }))
  expect(saved.record).toHaveLength(1); expect(saved.record[0].auth.secret).toBe('{{create_an_order_token}}')
  expect(JSON.stringify(saved.record)).not.toContain('hush-hush'); expect(saved.local).not.toContain('hush-hush')
  await shot(page, 'api-answer')

  await page.reload()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(answer).toContainText('201')
  expect(seen).toHaveLength(2)

  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.locator('.api-past li')).toHaveCount(2)
  await shot(page, 'api-history')
})

test('it opens ready to type, shows the answer under a long body, and Cancel sends nothing more', async ({ page }) => {
  const address = page.getByLabel('Address'), answer = page.getByRole('region', { name: 'Answer' }), send = page.getByRole('button', { name: 'Send', exact: true })
  await expect(address).toBeFocused()
  await address.fill(`${at}/orders`)
  await page.getByLabel('Method').click(); await page.getByRole('option', { name: 'POST' }).click()
  await page.getByLabel('Body', { exact: true }).fill(`{\n${Array.from({ length: 25 }, (_, i) => `"n${i}": ${i}`).join(',\n')}\n}`)
  await page.keyboard.press('Control+Enter')
  await expect(answer.getByText(/^\d{3} (?!ms)/)).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Save request' }).getByLabel('Name')).toHaveValue('orders')
  await page.getByRole('dialog', { name: 'Save request' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog', { name: 'Save request' })).toHaveCount(0)

  await address.fill(`${at}/slow`)
  await send.click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(send).toBeVisible()
  await page.waitForTimeout(1500)
  expect(seen.filter(s => s.url === '/slow')).toHaveLength(1)
})

test('an OpenAPI file becomes requests, and what has no value yet is asked for', async ({ page }) => {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Import' })
  await form.getByLabel('What to import').fill(`openapi: 3.0.0\ninfo: { title: Shop API }\nservers: [{ url: 'http://${at}' }]\npaths:\n  /orders/{id}:\n    get: { summary: Read an order }\n    delete: { summary: Delete an order }\n`)
  await form.getByRole('button', { name: 'Import' }).click()
  await page.getByRole('button', { name: 'GET Read an order' }).click()
  // The empty one that was open made way for it.
  await expect(page.getByRole('group', { name: 'Open requests' }).getByRole('button', { name: /^GET/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  // A part of the path is filled in in the request; its server is a variable of the collection.
  await page.getByRole('button', { name: 'Fill in' }).click()
  await expect(page.getByLabel('Value of id')).toBeFocused()
  await page.getByLabel('Value of id').fill('{{order}}')
  await page.getByRole('button', { name: 'Set it' }).click()
  const vars = page.getByRole('dialog', { name: 'Variables' })
  await vars.getByLabel('Value of order').fill('7')
  await shot(page, 'api-variables')
  await vars.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Answer' })).toContainText('401')
  expect(seen.map(s => [s.method, s.url])).toEqual([['GET', '/orders/7']])
  await shot(page, 'api-list')

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'API' }).click()
  await expect(page.getByRole('button', { name: 'DEL Delete an order' })).toBeVisible()
  await shot(page, 'api-page')
})

const collection = () => JSON.stringify({
  info: { name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, variable: [{ key: 'base', value: `http://${at}` }], auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
  item: [
    { name: 'Sign in', request: { method: 'POST', auth: { type: 'noauth' }, url: '{{base}}/login', body: { mode: 'raw', raw: '{"me":"{{who}}"}', options: { raw: { language: 'json' } } } }, event: [{ listen: 'prerequest', script: { exec: ["pm.variables.set('who', 'ada')", "pm.request.headers.add({ key: 'X-Sign', value: '1' })"] } }, { listen: 'test', script: { exec: ["pm.collectionVariables.set('token', pm.response.json().token)", "pm.test('gives a token', () => pm.expect(pm.response.json()).to.have.property('token'))", "console.log('signed in')"] } }] },
    { name: 'Orders', item: [{ name: 'List', request: { method: 'GET', url: '{{base}}/orders?page=1' }, event: [{ listen: 'test', script: { exec: ["pm.test('is made', () => pm.response.to.have.status(201))", "pm.test('has two', () => pm.expect(pm.response.json().order.lines[0].count).to.equal(3))"] } }] }] },
  ],
})
test('a Postman collection is imported with its scripts, sent and run', async ({ page }) => {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Import' })
  await form.getByLabel('What to import').fill(collection())
  await form.getByRole('button', { name: 'Import' }).click()
  await page.getByRole('button', { name: 'POST Sign in' }).click()
  const answer = page.getByRole('region', { name: 'Answer' }), send = page.getByRole('button', { name: 'Send', exact: true })
  await send.click()
  await expect(answer.getByRole('button', { name: 'Tests 1/1' })).toBeVisible()
  expect(JSON.parse(seen[0].body)).toEqual({ me: 'ada' })
  await answer.getByRole('button', { name: /^Console/ }).click()
  await expect(answer).toContainText('signed in'); await expect(answer).toContainText('X-Sign: 1')

  // The token its script kept signs in the next one, through the collection's own sign-in.
  await page.getByRole('button', { name: 'GET List' }).first().click()
  await send.click()
  await answer.getByRole('button', { name: 'Tests 1/2' }).click()
  await expect(answer.getByRole('listitem').filter({ hasText: 'has two' })).toContainText('expected 2 to equal 3')
  expect(seen[1]).toMatchObject({ auth: 'Bearer hush-hush', url: '/orders?page=1', cookie: 'sid=c-1' })
  await shot(page, 'postman-tests')
  await page.getByRole('button', { name: 'Auth Set' }).click()
  await expect(page.getByText('Bearer token, from Shop.')).toBeVisible()

  await page.getByRole('button', { name: 'Actions of Shop' }).click()
  await page.getByRole('menuitem', { name: 'Run…' }).click()
  const run = page.getByRole('dialog', { name: 'Run Shop' })
  await run.getByLabel('Data for the run').setInputFiles({ name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from('n\n1\n2\n') })
  await run.getByRole('button', { name: 'Run 2 requests' }).click()
  await expect(run.getByRole('button', { name: 'Run again' })).toBeVisible({ timeout: 25_000 })
  await expect(run.getByText('2 failed')).toBeVisible()
  await expect(run.getByRole('list', { name: 'Results' }).getByRole('button', { expanded: false })).toHaveText([/^POST.*Sign in/, /^GET.*List/, /^POST.*Sign in/, /^GET.*List/])
  await shot(page, 'postman-run')
  expect(await page.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))).not.toContain('hush-hush')
})

test('requests are dragged between folders, and a folder signs in for all in it', async ({ page }) => {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Import' })
  await form.getByLabel('What to import').fill(collection())
  await form.getByRole('button', { name: 'Import' }).click()
  await expect(page.locator('.api-tree .api-row-name')).toHaveText(['Shop', 'Sign in', 'Orders', 'List'])
  // A request is dragged into a folder, and a new folder is made with a sign-in of its own.
  await page.getByRole('button', { name: 'POST Sign in' }).first().dragTo(page.getByRole('button', { name: 'Orders', exact: true }))
  await expect(page.locator('.api-tree ul ul').getByRole('button', { name: 'POST Sign in' })).toBeVisible()
  await page.getByRole('button', { name: 'POST Sign in' }).first().dragTo(page.getByRole('button', { name: 'GET List' }).first())
  await expect(page.locator('.api-tree ul ul .api-row-name')).toHaveText(['Sign in', 'List'])
  await page.getByRole('button', { name: 'Actions of Shop' }).click()
  await page.getByRole('menuitem', { name: 'New folder' }).click()
  const folder = page.getByRole('dialog', { name: 'New folder' })
  await folder.getByLabel('Name').fill('Inside')
  await folder.getByRole('button', { name: 'Auth', exact: true }).click()
  await expect(folder.getByText('Bearer token, from Shop.')).toBeVisible()
  await folder.getByLabel('Type').click(); await page.getByRole('option', { name: 'API key' }).click()
  await folder.getByLabel('Key', { exact: true }).fill('X-Key'); await folder.getByLabel('Value', { exact: true }).fill('key-secret')
  await shot(page, 'postman-folder')
  await folder.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Inside', exact: true })).toBeVisible()
  expect(await page.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))).not.toContain('key-secret')
})
