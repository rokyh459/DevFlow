import { beforeEach, describe, expect, it, vi } from 'vitest'

const { call, config } = vi.hoisted(() => ({ call: vi.fn(), config: { client: 'x.apps.googleusercontent.com' } }))
vi.mock('../web/native', () => ({ call }))
vi.mock('@devflow/core/google/config', async original => {
  const real = await original<typeof import('@devflow/core/google/config')>()
  return { ...real, get GOOGLE_ANDROID_CLIENT_ID() { return config.client } }
})
import { launchWebAuthFlow } from '../web/google'
import { BASE_SCOPES, SERVICES } from '@devflow/core/google/config'

const page = (scopes: string[], more: Record<string, string> = {}) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ state: 's1', scope: [...BASE_SCOPES, ...scopes].join(' '), ...more })}`
const answer = async (url: string, interactive = true) => new URLSearchParams(new URL(await launchWebAuthFlow({ url, interactive })).hash.slice(1))

describe('Google’s sign-in on the phone', () => {
  beforeEach(() => { config.client = 'x.apps.googleusercontent.com'; call.mockReset(); call.mockImplementation(async (_: string, a: { scopes: string[] }) => ({ token: `t${call.mock.calls.length}`, scopes: a.scopes })) })

  it('gives Android’s token back as Google’s page would', async () => {
    const got = await answer(page(SERVICES.calendar.scopes, { prompt: 'select_account consent' }))
    expect(got.get('state')).toBe('s1')
    expect(got.get('access_token')).toBe('t1')
    expect(got.get('scope')?.split(' ')).toEqual(expect.arrayContaining(SERVICES.calendar.scopes))
    expect(call).toHaveBeenCalledWith('google_token', expect.objectContaining({ interactive: true, choose: true, account: null }))
  })

  it('asks for nothing but Calendar and Gmail', async () => {
    await expect(launchWebAuthFlow({ url: page(SERVICES.drive.scopes), interactive: true })).rejects.toThrow('only connects')
    expect(call).not.toHaveBeenCalled()
  })

  it('names the tokens Google may have refused, also when they were given for another question', async () => {
    const first = (await answer(page(SERVICES.gmail.scopes, { prompt: 'select_account consent' }))).get('access_token')
    await answer(page(SERVICES.gmail.scopes, { prompt: 'none', login_hint: 'ana@example.com' }), false)
    expect(call).toHaveBeenLastCalledWith('google_token', expect.objectContaining({ interactive: false, choose: false, account: 'ana@example.com', refused: expect.arrayContaining([first]) }))
  })

  it('says so when Google isn’t set up', async () => {
    config.client = ''
    await expect(launchWebAuthFlow({ url: page([]), interactive: true })).rejects.toThrow('isn’t set up')
    expect(call).not.toHaveBeenCalled()
  })
})
