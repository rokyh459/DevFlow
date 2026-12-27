import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Locator } from '@playwright/test'
import { expect } from './fixtures'
import { shot, test } from './local'

/** The API page, with the real helper and a server that allows no other site to read it. */
let server: Server, at = '', seen: { method: string; url: string; auth?: string; body: string; cookie?: string }[] = []
test.beforeAll(async () => {
  server = createServer(async (q, r) => {
    let body = ''
    for await (const c of q) body += c
    seen.push({ method: q.method!, url: q.url!, auth: q.headers.authorization, body, cookie: q.headers.cookie })
    if (q.url === '/login') { r.setHeader('Set-Cookie', 'sid=c-1; Path=/'); r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify({ token: 'hush-hush' })) }
    if (q.url === '/docs/openapi.json') { r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify({ openapi: '3.0.0', info: { title: 'Shop API' }, servers: [{ url: '/v1' }], paths: { '/orders': { get: { summary: 'List orders' } } } })) }
    if (q.url === '/page') { r.setHeader('Content-Type', 'text/html'); return r.end('<h1>Welcome</h1><p>shop shop</p><script>document.body.innerHTML = "ran"</script>') }
    if (q.url === '/slow') await new Promise(ok => setTimeout(ok, 6000))
    r.setHeader('Content-Type', 'application/json')
    r.statusCode = q.headers.authorization === 'Bearer hush-hush' ? 201 : 401
    r.end(JSON.stringify(r.statusCode === 201 ? { order: { id: 7, lines: [{ sku: 'A-1', count: 2 }] } } : { error: 'Sign in first' }))
  })
  // Just enough of a WebSocket: short texts, said back.
  server.on('upgrade', (q, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`)
    socket.on('error', () => {})
    socket.on('data', (d: Buffer) => { if ((d[0] & 15) !== 1) return socket.end(); const n = d[1] & 127, text = Buffer.from(`you said ${Buffer.from(d.subarray(6, 6 + n).map((b, i) => b ^ d[2 + (i % 4)]))}`); socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text])) })
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  at = `127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })
test.beforeEach(async ({ page }) => {
  seen = []
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Data' }).click()
  await page.getByRole('button', { name: 'API', exact: true }).click()
})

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

  await page.getByRole('button', { name: 'History' }).click()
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

test('params, files, cookies and code work as in Postman, and what is open stays open', async ({ page }) => {
  const address = page.getByLabel('Address'), answer = page.getByRole('region', { name: 'Answer' }), send = page.getByRole('button', { name: 'Send', exact: true })
  await address.fill(`http://${at}/orders?a=1`)
  await page.getByLabel('Name of parameter 2').fill('q'); await page.getByLabel('Value of parameter 2').fill('x y')
  await expect(address).toHaveValue(`http://${at}/orders?a=1&q=x%20y`)
  await page.getByLabel('Send a').uncheck()
  await expect(address).toHaveValue(`http://${at}/orders?q=x%20y`)
  await shot(page, 'postman-params')
  await page.getByLabel('Method').click(); await page.getByRole('option', { name: 'POST' }).click()
  // One that sends something starts with JSON.
  await expect(page.getByRole('combobox', { name: 'Kind of body', exact: true })).toHaveText('JSON')
  await page.getByLabel('Kind of body').click(); await page.getByRole('option', { name: /Form data/ }).click()
  await page.getByLabel('Name of field 1').fill('photo')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a file for photo' }).click()
  await (await chooser).setFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello file') })
  await expect(page.getByText('a.txt')).toBeVisible()
  await send.click()
  await expect(answer).toContainText('401')
  expect(seen[0].url).toBe('/orders?q=x%20y'); expect(seen[0].body).toMatch(/name="photo"; filename="a.txt"\r\nContent-Type: text\/plain\r\n\r\nhello file/)

  await page.getByRole('button', { name: 'Request actions' }).click()
  await page.getByRole('menuitem', { name: 'Show as code…' }).click()
  const code = page.getByRole('dialog', { name: 'The request as code' })
  await code.getByLabel('Language').click(); await page.getByRole('option', { name: 'Python, requests' }).click()
  await expect(code.locator('pre')).toContainText('files=[("photo", open("a.txt", "rb"))]')
  await shot(page, 'postman-code')
  await code.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'New request', exact: true }).click()
  await address.fill(`http://${at}/page`)
  await send.click()
  await answer.getByLabel('Find in the answer').fill('shop')
  await expect(answer.getByRole('status')).toHaveText('1 of 2')
  await answer.getByRole('button', { name: 'Preview' }).click()
  // Drawn, and its script didn't run.
  await expect(page.frameLocator('iframe[title="The answer as a page"]').getByRole('heading', { name: 'Welcome' })).toBeVisible()
  await shot(page, 'postman-preview')

  const tabs = page.getByRole('group', { name: 'Open requests' })
  await expect(tabs.getByRole('button', { name: /^(GET|POST)/ })).toHaveCount(2)
  await page.waitForTimeout(700) // they are kept a moment after the last key
  await page.reload()
  await expect(tabs.getByRole('button', { name: /^(GET|POST)/ })).toHaveCount(2)
  await tabs.getByRole('button', { name: /^POST/ }).click()
  await expect(page.getByText('a.txt')).toBeVisible()
  await tabs.getByRole('button', { name: /^Close .*orders/ }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(address).toHaveValue(`http://${at}/orders?q=x%20y`)
})

test('a WebSocket is talked to, and variables are suggested', async ({ page }) => {
  const address = page.getByLabel('Address')
  await address.fill('x{{$gu')
  await expect(page.getByRole('option', { name: /\$guid/ })).toBeVisible()
  await address.press('Enter')
  await expect(address).toHaveValue('x{{$guid}}')
  await address.fill(`ws://${at}`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  const said = page.getByRole('region', { name: 'Messages' })
  await expect(said.getByText('Connected', { exact: true })).toBeVisible()
  await page.getByLabel('Message', { exact: true }).fill('hi')
  await page.getByRole('button', { name: 'Send the message' }).click()
  await expect(said).toContainText('you said hi')
  await shot(page, 'postman-socket')
})

const paste = (field: Locator, text: string) => field.evaluate((el, text) => { const data = new DataTransfer(); data.setData('text', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })) }, text)

test('a new request has its kinds of sign-in and body a press away', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'No answer yet' })).toBeVisible()
  const part = (name: string) => page.getByRole('group', { name: 'Part of the request' }).getByText(name, { exact: true }).click()
  await part('Auth')
  await page.getByRole('group', { name: 'Sign in with' }).getByRole('button', { name: 'Bearer token' }).click()
  await expect(page.getByRole('combobox', { name: 'Type', exact: true })).toHaveText('Bearer token')
  await expect(page.getByLabel('Token', { exact: true })).toBeVisible()
  await part('Body')
  await page.getByRole('button', { name: 'Make it a POST' }).click()
  await page.getByLabel('Kind of body').click(); await page.getByRole('option', { name: 'None' }).click()
  await page.getByRole('group', { name: 'Send a body as' }).getByRole('button', { name: 'JSON' }).click()
  await expect(page.getByRole('combobox', { name: 'Kind of body', exact: true })).toHaveText('JSON')
})

test('several headers and a .env are pasted at once, and a GET can become a POST', async ({ page }) => {
  await page.getByLabel('Address').fill(`{{base}}/orders`)
  const parts = page.getByRole('group', { name: 'Part of the request' })
  await parts.getByRole('button', { name: /^Headers/ }).click()
  await paste(page.getByLabel('Name of header 1'), 'Accept: text/csv\nX-Trace: 1')
  await expect(page.getByLabel('Name of header 2')).toHaveValue('X-Trace'); await expect(page.getByLabel('Value of header 1')).toHaveValue('text/csv')
  // What is typed isn't added a second time.
  await page.getByRole('button', { name: '2 more are added when it is sent' }).click()
  await expect(page.getByText('gzip, deflate, br')).toBeVisible()
  await parts.getByRole('button', { name: /^Body/ }).click()
  await page.getByRole('button', { name: 'Make it a POST' }).click()
  await expect(page.getByRole('combobox', { name: 'Method', exact: true })).toHaveText('POST')
  await page.getByLabel('Body', { exact: true }).fill('{\n"a": 1,,\n}')
  await expect(page.getByText('Not valid JSON: look at line 2.')).toBeVisible()

  await page.getByRole('button', { name: 'Set it' }).click()
  const vars = page.getByRole('dialog', { name: 'Variables', exact: true })
  await vars.getByRole('button', { name: 'New environment' }).click()
  await paste(vars.getByLabel('Name of variable 1'), `# here\nbase=http://${at}\nAPI_TOKEN="hush-hush"`)
  // What looks like a secret is hidden, and can be looked at.
  await expect(vars.getByLabel('Value of API_TOKEN')).toHaveAttribute('type', 'password')
  await vars.getByRole('button', { name: 'Show it' }).click()
  await expect(vars.getByLabel('Value of API_TOKEN')).toHaveValue('hush-hush'); await expect(vars.getByLabel('Value of API_TOKEN')).toHaveAttribute('type', 'text')
  await expect(vars.getByLabel('Use for requests')).toBeChecked()
  // Closing it with something typed asks first.
  await vars.getByLabel('Name of the environment').fill('Local')
  await vars.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('dialog', { name: /^Close/ }).getByRole('button', { name: 'Cancel' }).click()
  await vars.getByRole('button', { name: 'Every environment' }).click()
  await vars.getByLabel('Remove base').click()
  await vars.getByRole('button', { name: 'Save' }).click()
  await expect(vars).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Environment', exact: true })).toHaveText('Local')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Answer' })).toContainText('401')
  expect(seen.map(s => [s.method, s.url])).toEqual([['POST', '/orders']])
})

test('Import says what it found: files, and an OpenAPI file by its address', async ({ page }) => {
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Import' }), list = form.getByRole('list', { name: 'To import' })
  await form.getByLabel('What to import').fill(`http://${at}/docs/openapi.json`)
  await form.getByRole('button', { name: 'Read the file' }).click()
  await expect(list).toContainText('OpenAPI: Shop API, 1 request')
  await form.getByLabel('Files to import').setInputFiles([{ name: '.env.staging', mimeType: 'text/plain', buffer: Buffer.from('who=ada') }, { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"a":') }])
  await expect(list).toContainText('The environment staging, with 1 variable'); await expect(list).toContainText('This JSON can’t be read')
  await expect(form.getByRole('button', { name: 'Import 1 request' })).toBeDisabled()
  await form.getByRole('button', { name: 'Take out broken.json' }).click()
  await form.getByRole('button', { name: 'Import 1 request' }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Environment', exact: true })).toHaveText('staging')
  await page.getByRole('button', { name: 'GET List orders' }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Answer' })).toContainText('401')
  expect(seen.map(s => s.url)).toEqual(['/docs/openapi.json', '/v1/orders'])
})
