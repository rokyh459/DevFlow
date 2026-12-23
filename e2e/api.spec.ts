import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect } from './fixtures'
import { shot, test } from './local'

/** The API page, with the real helper and a server that allows no other site to read it. */
let server: Server, at = '', seen: { method: string; url: string; auth?: string; body: string }[] = []
test.beforeAll(async () => {
  server = createServer(async (q, r) => {
    let body = ''
    for await (const c of q) body += c
    seen.push({ method: q.method!, url: q.url!, auth: q.headers.authorization, body })
    r.setHeader('Content-Type', 'application/json')
    r.statusCode = q.headers.authorization === 'Bearer hush-hush' ? 201 : 401
    r.end(JSON.stringify(r.statusCode === 201 ? { order: { id: 7, lines: [{ sku: 'A-1', count: 2 }] } } : { error: 'Sign in first' }))
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  at = `127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => { server.close() })
test.beforeEach(async ({ page }) => {
  seen = []
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Data' }).click()
  await page.getByRole('button', { name: 'API', exact: true }).click()
})

test('a pasted cURL command is sent, saved without its secret, and sent again after a reload', async ({ page }) => {
  await shot(page, 'api-empty')
  await page.getByRole('button', { name: 'New request' }).first().click()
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
  await expect(page.getByText(/on this computer only/)).toBeVisible()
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

  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.locator('.api-past li')).toHaveCount(2)
  await shot(page, 'api-history')
})

test('an OpenAPI file becomes requests, and what has no value yet is asked for', async ({ page }) => {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Import' })
  await form.getByLabel('cURL or OpenAPI').fill(`openapi: 3.0.0\ninfo: { title: Shop API }\nservers: [{ url: 'http://${at}' }]\npaths:\n  /orders/{id}:\n    get: { summary: Read an order }\n    delete: { summary: Delete an order }\n`)
  await form.getByRole('button', { name: 'Import' }).click()
  await page.getByRole('button', { name: /Read an order/ }).click()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Set it' }).click()
  const vars = page.getByRole('dialog', { name: 'Variables' })
  await vars.getByLabel('Value of id').fill('7')
  await shot(page, 'api-variables')
  await vars.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Answer' })).toContainText('401')
  expect(seen.map(s => [s.method, s.url])).toEqual([['GET', '/orders/7']])
  await shot(page, 'api-list')

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'API' }).click()
  await expect(page.getByRole('button', { name: /Delete an order/ })).toBeVisible()
  await shot(page, 'api-page')
})
