import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { setAsk } from '@devflow/core/link/ask'
import { createLink, META_KEY, type State } from '@devflow/backend/github/link/link'
import { look, merge, readEntry, type Entry } from '@devflow/backend/github/link/share'
import { freshAuth } from '@devflow/core/github/token'
import { getAuth, setAuth } from '@devflow/core/session'
import '../../../tests/support/helpers'

const gh = (login: string, token = 't', more = {}) => ({ login, token, name: null, avatarUrl: null, method: 'oauth', ...more })
const signedIn = (login: string, at: number, token = 't', more = {}): Entry => look('github', gh(login, token, more), { account: null, since: 0, at: 0, out: null }, at)
const none = look('github', null, undefined, 0)
/** Both sides end up with this. */
const both = (a: Entry, b: Entry) => { const x = merge('github', a, b), y = merge('github', b, a); expect(x).toEqual(y); return x }

test('a sign-in on one side reaches the side that has none', () => {
  expect(both(signedIn('octo', 5), none).value).toEqual(gh('octo'))
  // Signed in before the two ever met.
  expect(both(look('github', gh('octo'), undefined, 9), none).value).toEqual(gh('octo'))
})

test('the later token of one account wins, whichever side renewed it', () => {
  const start = signedIn('octo', 5)
  const renewed = look('github', gh('octo', 'new'), start, 20, true)
  expect(both(start, renewed).value).toEqual(gh('octo', 'new'))
})

test('signing out on one side signs the other out, even when it renewed its token since', () => {
  const start = signedIn('octo', 5)
  const gone = look('github', null, start, 10)
  expect(both(start, gone).value).toBeNull()
  expect(both(look('github', gh('octo', 'new'), start, 30, true), gone).value).toBeNull()
  // And signing in again afterwards counts again.
  expect(both(look('github', gh('octo', 'again'), gone, 40), gone).value).toEqual(gh('octo', 'again'))
})

test('two different accounts are left alone', () => {
  const a = signedIn('octo', 5), b = signedIn('hubot', 9)
  expect(merge('github', a, b).account).toBe('octo')
  expect(merge('github', b, a).account).toBe('hubot')
  // Signing out of one of them doesn't bring the other one in.
  expect(merge('github', look('github', null, b, 20), a).value).toBeNull()
  expect(merge('github', a, look('github', null, b, 20)).account).toBe('octo')
})

test('switching accounts on one side switches the other', () => {
  const start = signedIn('octo', 5)
  expect(both(start, look('github', gh('hubot'), start, 10)).account).toBe('hubot')
})

test('both on one account before they met: the longest token, and the services of both with the stricter limits', () => {
  const was = (v: object, kind: 'github' | 'google' = 'github') => look(kind, v, undefined, 1)
  expect(both(was(gh('octo', 'a', { expiresAt: 100 })), was(gh('octo', 'b', { expiresAt: 900 }))).value!.token).toBe('b')
  const g = (services: string[], agents = {}) => was({ email: 'o@x.io', services, agents, scopes: services }, 'google')
  const x = g(['drive'], { drive: 'read' }), y = g(['gmail'], { drive: 'ask', gmail: 'off' })
  const one = merge('google', x, y)
  expect(one).toEqual(merge('google', y, x))
  expect(one.value).toMatchObject({ services: ['drive', 'gmail'], scopes: ['drive', 'gmail'], agents: { drive: 'read', gmail: 'off' } })
})

test('what isn’t a sign-in isn’t taken', () => {
  for (const bad of [null, 'x', {}, { value: { token: 'x' }, since: 1, at: 1 }, { value: gh('octo'), since: '1', at: 1 }]) expect(readEntry('github', bad)).toBeNull()
})

/* ── One side of the link, with chrome.storage, and the other side played by the test ── */

let store: Record<string, any>
let link: ReturnType<typeof createLink>
let sent: any[]
const listeners = new Set<(keys: string[]) => void>()
beforeEach(() => {
  store = {}; sent = []; listeners.clear()
  const changed = (keys: string[]) => { for (const f of listeners) f(keys) }
  const area = {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, structuredClone(store[x])])),
    set: async (o: object) => { Object.assign(store, structuredClone(o)); changed(Object.keys(o)) },
    remove: async (k: string | string[]) => { for (const x of [k].flat()) delete store[x]; changed([k].flat()) },
  }
  vi.stubGlobal('chrome', { storage: { local: area, session: { remove: async () => {}, get: async () => ({}) } } })
  link = createLink({})
  listeners.add(keys => link.changed(keys))
})
afterEach(() => { vi.unstubAllGlobals(); setAsk(null) })
const states = (): State[] => sent.filter(m => m.type === 'state').map(m => m.items)
const last = () => states().at(-1)!.devflow_auth

test('tells its sign-in, takes a newer one, and stops when both agree', async () => {
  store.devflow_auth = gh('octo', 'old')
  const peer = link.attach(m => sent.push(m))
  await vi.waitFor(() => expect(last().value).toEqual(gh('octo', 'old')))
  const newer = { devflow_auth: { ...last(), value: gh('octo', 'new'), at: Date.now() + 5 } }
  await peer.receive({ type: 'state', items: newer as State })
  expect(store.devflow_auth.token).toBe('new')
  const n = sent.length
  await peer.receive({ type: 'state', items: states().at(-1)! })
  await link.announce()
  expect(sent.length).toBe(n)
})

test('two accounts don’t send each other around in circles', async () => {
  store.devflow_auth = gh('octo')
  const peer = link.attach(m => sent.push(m))
  const other = { devflow_auth: signedIn('hubot', 9) }
  for (let i = 0; i < 5; i++) await peer.receive({ type: 'state', items: other })
  expect(store.devflow_auth.login).toBe('octo')
  expect(states().length).toBeLessThanOrEqual(2)
})

test('signing in and out here is told', async () => {
  link.attach(m => sent.push(m))
  await link.announce()
  await chrome.storage.local.set({ devflow_auth: gh('octo') })
  await vi.waitFor(() => expect(last().account).toBe('octo'))
  await chrome.storage.local.remove('devflow_auth')
  await vi.waitFor(() => expect(last()).toMatchObject({ value: null, out: { account: 'octo' } }))
})

test('deleting a workspace here doesn’t sign it out over there', async () => {
  const ws = (id: string) => ({ id, name: id, logo: {}, color: 'blue', createdAt: '' })
  store.devflow_workspaces = [ws('default'), ws('w2')]
  store['devflow_auth@w2'] = gh('octo')
  link.attach(m => sent.push(m))
  await vi.waitFor(() => expect(states().at(-1)!['devflow_auth@w2'].account).toBe('octo'))
  await chrome.storage.local.set({ devflow_workspaces: [ws('default')] })
  await chrome.storage.local.remove('devflow_auth@w2')
  await link.announce()
  expect(states().at(-1)).not.toHaveProperty(['devflow_auth@w2'])
  expect(store[META_KEY]).not.toHaveProperty(['devflow_auth@w2'])
})

test('a workspace only the other side has is left out', async () => {
  const peer = link.attach(m => sent.push(m))
  await peer.receive({ type: 'state', items: { 'devflow_auth@elsewhere': signedIn('octo', 5) } })
  expect(store).not.toHaveProperty(['devflow_auth@elsewhere'])
})

test('a question goes only to a side that runs, and doesn’t wait for one that stopped', async () => {
  const peer = link.attach(m => sent.push(m), false)
  expect(await link.ask('github', { login: 'octo' }, 'default')).toBeNull()
  peer.setLive(true)
  const answer = link.ask('github', { login: 'octo' }, 'default')
  const q = sent.find(m => m.type === 'ask')
  await peer.receive({ type: 'answer', id: q.id, answer: gh('octo', 'new') })
  expect(await answer).toEqual(gh('octo', 'new'))
  const unanswered = link.ask('github', { login: 'octo' }, 'default')
  peer.close()
  expect(await unanswered).toBeNull()
})

test('a GitHub token about to run out is renewed by the other side, and by this one when nobody answers', async () => {
  const old = { ...gh('octo', 'old'), method: 'oauth' as const, refreshToken: 'r1', expiresAt: Date.now() + 1000 }
  const fetched = vi.fn(async () => new Response(JSON.stringify({ access_token: 'mine', refresh_token: 'r2', expires_in: 28800 })))
  await setAuth(old)
  setAsk((async () => ({ ...old, token: 'theirs', refreshToken: 'r9', expiresAt: Date.now() + 8 * 3600_000 })) as never)
  expect((await freshAuth(fetched as never)).token).toBe('theirs')
  expect((await getAuth())!.refreshToken).toBe('r9')
  expect(fetched).not.toHaveBeenCalled()
  await setAuth(old)
  setAsk((async () => null) as never)
  expect((await freshAuth(fetched as never)).token).toBe('mine')
})
