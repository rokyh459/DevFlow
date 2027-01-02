import { beforeEach, expect, it, vi } from 'vitest'

/** The helper's end of the connection: what DevFlow sends it, and a way to answer. */
function fakeHelper() {
  const sent: any[] = [], hears: ((m: unknown) => void)[] = []
  const port = { postMessage: (m: unknown) => { sent.push(m) }, disconnect() {}, onMessage: { addListener: (f: (m: unknown) => void) => { hears.push(f) } }, onDisconnect: { addListener() {} } }
  const connect = vi.fn(() => port)
  const ask = async (message: { id: string } & Record<string, unknown>) => { hears.forEach(f => f(message)); await vi.waitFor(() => expect(sent.some(m => m.id === message.id)).toBe(true)); return sent.find(m => m.id === message.id) }
  return { sent, connect, ask, hear: (m: unknown) => hears.forEach(f => f(m)) }
}
/** Each test has a worker that has just started, so nothing is read or connected yet. */
let helper: ReturnType<typeof fakeHelper>
beforeEach(() => {
  vi.resetModules()
  helper = fakeHelper()
  const chromeWas = (globalThis as any).chrome ?? {}
  vi.stubGlobal('chrome', { ...chromeWas, runtime: { ...chromeWas.runtime, id: 'devflow', connectNative: helper.connect, getManifest: () => ({ version: '1.0.0' }) }, storage: { ...chromeWas.storage, local: { get: async () => ({}), set: async () => {}, ...chromeWas.storage?.local } } })
})
// chrome stays: the bridge writes its status a moment after a test has ended.

it('a worker that has just started offers agents only the tools of what is on', async () => {
  const { execute } = await import('../../../tests/support/helpers')
  await execute('modules.set', { choices: { snippets: false } })
  const { connectBridge } = await import('@devflow/worker/mcpBridge')
  await connectBridge()
  const names = helper.sent.find(m => m.type === 'hello').tools.map((t: { name: string }) => t.name)
  expect(names).toContain('overview')
  expect(names).not.toContain('snippet_create')
}, 30_000) // all of DevFlow's code is loaded for it

it('with agents off nothing connects by itself, and one that asks anyway is told why', async () => {
  const { execute } = await import('../../../tests/support/helpers')
  await execute('modules.set', { choices: { agents: false } })
  const { connectBridge } = await import('@devflow/worker/mcpBridge')
  await connectBridge()
  expect(helper.connect).not.toHaveBeenCalled()
  // Databases still need the helper.
  await connectBridge(true)
  expect(helper.sent.find(m => m.type === 'hello').tools).toEqual([])
  expect((await helper.ask({ type: 'request', id: '1:1', method: 'tools/list' })).result.tools).toEqual([])
  const answer = await helper.ask({ type: 'request', id: '1:2', method: 'tools/call', params: { name: 'overview', arguments: {} } })
  expect(answer.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('turned AI agents off') }] })
}, 30_000)

it('a helper that is older than DevFlow is started again once, and the request goes through', async () => {
  const { dbRequest } = await import('@devflow/worker/mcpBridge')
  // The helper that runs knows only `known`; the one started after it has all.
  let starts = 0, updates = true
  helper.connect.mockImplementation((() => {
    const old = ++starts === 1 || !updates, hears: ((m: unknown) => void)[] = []
    return {
      postMessage: (m: any) => {
        if (m.type !== 'db') return
        const ok = !old || m.op === 'known'
        setTimeout(() => hears.forEach(f => f({ type: 'db-result', id: m.id, ok, result: 'done', error: ok ? undefined : 'The helper on this computer is older than DevFlow.' })))
      },
      disconnect() {}, onMessage: { addListener: (f: (m: unknown) => void) => { hears.push(f) } }, onDisconnect: { addListener() {} },
    }
  }) as never)
  expect(await dbRequest({ op: 'known' })).toBe('done')
  expect(await Promise.all([dbRequest({ op: 'new' }), dbRequest({ op: 'new' }), dbRequest({ op: 'known' })])).toEqual(['done', 'done', 'done'])
  expect(starts).toBe(2)
  // One that can't update itself isn't started again and again.
  vi.resetModules()
  starts = 0; updates = false
  const again = await import('@devflow/worker/mcpBridge')
  for (let i = 0; i < 3; i++) await expect(again.dbRequest({ op: 'new' })).rejects.toThrow('older than DevFlow')
  expect(starts).toBe(2)
}, 30_000)

it('the worker asks the helper itself: a message it sends would never reach it', async () => {
  const chromeNow = (globalThis as any).chrome
  const sendMessage = vi.fn(async () => { throw new Error('Could not establish connection. Receiving end does not exist.') })
  vi.stubGlobal('chrome', { ...chromeNow, runtime: { ...chromeNow.runtime, sendMessage } })
  await import('@devflow/worker/mcpBridge')
  const { sources } = await import('@devflow/core/local/sources')
  const answerNext = async (answer: object) => {
    const asked = await vi.waitFor(() => { const m = helper.sent.find(m => m.type === 'db'); expect(m).toBeTruthy(); return m })
    helper.sent.splice(helper.sent.indexOf(asked), 1)
    helper.hear({ type: 'db-result', id: asked.id, ...answer })
    return asked.op
  }
  const links = sources.links()
  expect(await answerNext({ ok: true, result: { links: [{ link: 'a', path: '/a', kind: 'file', off: [] }] } })).toBe('local.sourceLinks')
  expect(await links).toMatchObject([{ link: 'a' }])
  const failed = expect(sources.state('a')).rejects.toMatchObject({ message: 'It is gone.', code: 'failed' })
  await answerNext({ ok: false, error: 'It is gone.' })
  await failed
  expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'devflow:db' }))
}, 30_000)
