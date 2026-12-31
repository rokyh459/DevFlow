/**
 * Google's sign-in on the phone, in the place of chrome.identity.launchWebAuthFlow: core/google/auth.ts makes the address of
 * Google's page as everywhere, and gets back the address that page would have ended at. In between, Android's own sign-in
 * gives the token (Google.kt), without a web page, and renews it without asking.
 */
import { BASE_SCOPES, GOOGLE_ANDROID_CLIENT_ID, SERVICES } from '@devflow/core/google/config'
import { call } from './native'

export const REDIRECT = 'https://tauri.localhost/google'
/** Google knows the phone's app by a client of its own; until there is one, it can't be asked (docs/android.md). */
export const googleSetUp = () => !!GOOGLE_ANDROID_CLIENT_ID

/** All the phone asks Google for. */
const ALLOWED = [...BASE_SCOPES, ...SERVICES.calendar.scopes, ...SERVICES.gmail.scopes]
/** Play services doesn't say how long a token still works, only that it does now. Asking it again is quick and stays on the phone. */
const GOOD_FOR = 10 * 60
/** Tokens given lately. DevFlow only asks again while one should still work when Google refused it, so none of them is an answer. */
let given: { token: string; until: number }[] = []

export async function launchWebAuthFlow({ url, interactive = false }: { url: string; interactive?: boolean }): Promise<string> {
  if (!googleSetUp()) throw new Error('Google isn’t set up in this app yet.')
  const asked = new URL(url).searchParams, scopes = (asked.get('scope') ?? '').split(' ').filter(Boolean), account = asked.get('login_hint')
  if (scopes.some(s => !ALLOWED.includes(s))) throw new Error('The phone only connects Google Calendar and Gmail.')
  given = given.filter(g => g.until > Date.now())
  const got = await call<{ token: string; scopes: string[] }>('google_token', {
    scopes, account, interactive, choose: !!asked.get('prompt')?.includes('select_account'), refused: given.map(g => g.token),
  })
  given.push({ token: got.token, until: Date.now() + GOOD_FOR * 1000 })
  return `${REDIRECT}#${new URLSearchParams({ state: asked.get('state') ?? '', access_token: got.token, expires_in: String(GOOD_FOR), scope: got.scopes.join(' ') })}`
}
