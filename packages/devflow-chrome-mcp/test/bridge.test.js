import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createDecoder, encode, lineReader } from '../src/framing.js'
import { builtExtensionId, unpackedExtensionId } from '../src/paths.js'

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'devflow-mcp.js')
const HOME = mkdtempSync(path.join(tmpdir(), 'dfm-'))
const env = { ...process.env, DEVFLOW_HOME: HOME }
const children = []
const helpers = []
after(() => { children.forEach(c => c.kill()); rmSync(HOME, { recursive: true, force: true }) })

test('native framing round-trips, split across chunks', () => {
  const got = []
  const feed = createDecoder(m => got.push(m))
  const bytes = Buffer.concat([encode({ a: 1 }), encode({ b: 'é✓' })])
  for (let i = 0; i < bytes.length; i += 3) feed(bytes.subarray(i, i + 3))
  assert.deepEqual(got, [{ a: 1 }, { b: 'é✓' }])
})

test('line reader handles partial lines', () => {
  const got = []
  const feed = lineReader(m => got.push(m))
  feed(Buffer.from('{"x":1}\n{"y"'))
  feed(Buffer.from(':2}\n'))
  assert.deepEqual(got, [{ x: 1 }, { y: 2 }])
})

test('unpacked extension id matches Chrome’s scheme', () => {
  const id = unpackedExtensionId('/tmp/ext')
  assert.match(id, /^[a-p]{32}$/)
})

test('a key in the manifest fixes the id, wherever the folder is', async () => {
  const { RELEASE_KEY } = await import('../../../scripts/lib/extension-keys.mjs')
  const [a, b] = ['a', 'b'].map(name => {
    const dir = path.join(HOME, name)
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ name: 'DevFlow', key: RELEASE_KEY }))
    return dir
  })
  assert.equal(builtExtensionId(a), 'kfdgjlelbchnjeakddeobnobocoologa')
  assert.equal(builtExtensionId(b), builtExtensionId(a))
  assert.equal(builtExtensionId('/tmp/none'), unpackedExtensionId('/tmp/none'))
})

/** A fake DevFlow: plays the extension's side of native messaging against the real host. */
function fakeExtension() {
  const host = spawn(process.execPath, [BIN, 'host', 'chrome-extension://abc/'], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  children.push(host)
  const seen = []
  host.stdout.on('data', createDecoder(message => {
    seen.push(message)
    if (message.type !== 'request') return
    const result = message.method === 'tools/list'
      ? { tools: TOOLS }
      : { content: [{ type: 'text', text: `created ${message.params.arguments.title}` }] }
    host.stdin.write(encode({ type: 'response', id: message.id, result }))
  }))
  host.stdin.write(encode({ type: 'hello', version: '2.0.0', id: 'abc', workspace: 'Personal', tools: TOOLS }))
  const helper = { host, seen }
  helpers.push(helper)
  return helper
}

const TOOLS = [{ name: 'task_create', description: 'Create a task', inputSchema: { type: 'object' } }]

/** An MCP client driving the real server over stdio. */
function mcpClient() {
  const server = spawn(process.execPath, [BIN], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  children.push(server)
  const pending = new Map()
  const notes = []
  let id = 0
  server.stdout.on('data', lineReader(m => {
    if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } else notes.push(m)
  }))
  const request = (method, params = {}) => new Promise(resolve => {
    const n = ++id
    pending.set(n, resolve)
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
  })
  const notify = method => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`)
  return { server, request, notify, notes }
}

const until = async (check, ms = 5000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await check()) return; await new Promise(r => setTimeout(r, 50)) }
  throw new Error('timed out')
}

test('agent ⇄ server ⇄ host ⇄ DevFlow', async () => {
  const client = mcpClient()
  const init = await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })
  // Near the start, as some agents cut the rest.
  assert.ok(init.result.instructions.slice(0, 600).includes('guide({ topic: "suggestions" })'))
  assert.equal(init.result.serverInfo.name, 'devflow')
  client.notify('notifications/initialized')

  // Before DevFlow is up: status says so, calls explain, nothing hangs.
  const down = await client.request('tools/call', { name: 'status', arguments: {} })
  assert.equal(down.result.isError, true)
  const early = await client.request('tools/call', { name: 'task_create', arguments: { title: 'x' } })
  assert.match(early.result.content[0].text, /not reachable/)

  const { host, seen } = fakeExtension()
  await until(async () => !(await client.request('tools/call', { name: 'status', arguments: {} })).result.isError)
  assert.ok(client.notes.some(n => n.method === 'notifications/tools/list_changed'))
  await until(() => seen.some(m => m.type === 'clients' && m.count === 1))
  // DevFlow is told who it is before it asks for anything.
  await until(() => seen.some(m => m.type === 'clients' && m.clients.some(c => c.name === 't' && c.version === '0' && c.folder === path.basename(process.cwd()))))

  const list = await client.request('tools/list')
  assert.deepEqual(list.result.tools.map(t => t.name), ['status', 'task_create'])

  const call = await client.request('tools/call', { name: 'task_create', arguments: { title: 'Ship it' } })
  assert.equal(call.result.content[0].text, 'created Ship it')

  // A second agent at the same time.
  const other = mcpClient()
  await other.request('initialize', { protocolVersion: '2025-06-18' })
  await until(async () => !(await other.request('tools/call', { name: 'status', arguments: {} })).result.isError)
  const second = await other.request('tools/call', { name: 'task_create', arguments: { title: 'Two' } })
  assert.equal(second.result.content[0].text, 'created Two')
  await until(() => seen.some(m => m.type === 'clients' && m.count === 2))

  // Chrome starts again with the same tools: the agent isn't made to read them all again.
  const told = client.notes.length, isUp = async () => !(await client.request('tools/call', { name: 'status', arguments: {} })).result.isError
  host.stdin.end()
  await until(async () => !(await isUp()))
  fakeExtension()
  await until(isUp)
  assert.equal(client.notes.length, told)
})

test('a database request keeps a type and an id of its own', async () => {
  // A Redis that writes down what it is asked.
  const asked = []
  const redis = net.createServer(socket => socket.on('data', data => {
    const words = String(data).split('\r\n').filter(w => w && !/^[*$]\d+$/.test(w))
    asked.push(words)
    socket.write(words[0] === 'SCAN' ? '*2\r\n$1\r\n0\r\n*0\r\n' : '$0\r\n\r\n')
  }))
  await new Promise(done => redis.listen(0, '127.0.0.1', done))
  const { host, seen } = fakeExtension()
  const scan = (id, own) => host.stdin.write(encode({ op: 'redis.scan', server: { engine: 'redis', host: '127.0.0.1', port: redis.address().port }, database: 0, own, type: 'db', id }))
  try {
    scan('db1', {})
    await until(() => seen.some(m => m.id === 'db1'))
    scan('db2', { type: 'hash' })
    await until(() => seen.some(m => m.id === 'db2'))
    assert.ok(seen.filter(m => m.type === 'db-result').every(m => m.ok))
    assert.deepEqual(asked.filter(w => w[0] === 'SCAN').map(w => w.slice(4)), [[], ['TYPE', 'hash']])
  } finally { host.stdin.end(); redis.close() }
})

test('a request over 1 MB goes to Chrome in parts that join back', async () => {
  const { toParts, MAX_TO_CHROME } = await import('../src/framing.js')
  const small = { type: 'request', id: '1:1', params: { a: 1 } }
  assert.deepEqual(toParts(small), [small])
  const big = { type: 'request', id: '1:2', params: { data: 'x'.repeat(2_500_000), note: 'é✓' } }
  const parts = toParts(big)
  assert.ok(parts.length > 1)
  for (const p of parts) assert.ok(encode(p).length < MAX_TO_CHROME + 4)
  const joined = Buffer.concat(parts.sort((a, b) => a.index - b.index).map(p => Buffer.from(p.data, 'base64')))
  assert.deepEqual(JSON.parse(joined.toString('utf8')), big)
})

test('uploads read their localPath; nothing else does', async () => {
  const { withLocalFiles } = await import('../src/localFiles.js')
  const file = path.join(HOME, 'shot.png')
  writeFileSync(file, Buffer.from([1, 2, 3]))
  const photos = withLocalFiles({ name: 'photos_write', arguments: { changes: [{ action: 'photos.add', input: { localPath: file } }] } })
  assert.deepEqual(photos.arguments.changes[0].input, { localPath: file, data: 'AQID', name: 'shot.png', mime: 'image/png' })
  const attach = withLocalFiles({ name: 'doc_attach', arguments: { localPath: file, name: 'Mine' } })
  assert.equal(attach.arguments.name, 'Mine')
  assert.equal(attach.arguments.data, 'AQID')
  const text = { name: 'drive_write', arguments: { changes: [{ action: 'drive.upload', input: { localPath: file, text: 'hi' } }] } }
  assert.deepEqual(withLocalFiles(text), text)
  const other = { name: 'repo_write', arguments: { changes: [{ action: 'repo.file', input: { localPath: file } }] } }
  assert.deepEqual(withLocalFiles(other), other)
  assert.throws(() => withLocalFiles({ name: 'doc_attach', arguments: { localPath: path.join(HOME, 'none.png') } }), /There is no file/)
})

test('when the newest of two helpers ends, the other takes its place', async () => {
  fakeExtension()
  const client = mcpClient()
  await client.request('initialize', { protocolVersion: '2025-06-18' })
  const works = async () => !(await client.request('tools/call', { name: 'task_create', arguments: { title: 'x' } })).result.isError
  await until(works)
  const newer = fakeExtension()
  // A client that starts sooner than the newer helper would find the older one and stay with it.
  // Its number is written just before its socket moves into place, so both are waited for.
  const { pid } = newer.host
  await until(() => readFileSync(path.join(HOME, 'bridge.pid'), 'utf8') === String(pid) && !existsSync(path.join(HOME, `b${pid}.sock`)))
  const late = mcpClient()
  await late.request('initialize', { protocolVersion: '2025-06-18' })
  await until(() => newer.seen.some(m => m.type === 'clients' && m.count > 0))
  newer.host.stdin.end()
  await until(async () => !(await late.request('tools/call', { name: 'task_create', arguments: { title: 'y' } })).result.isError, 8000)
  // Any that still runs may take it: those of the tests before are there too.
  assert.ok(helpers.some(h => h !== newer && h.seen.some(m => m.type === 'request' && m.params?.arguments?.title === 'y')))
})
