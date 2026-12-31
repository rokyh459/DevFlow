import { emitChange } from '../events'
import { logSignIn } from '../log/log'
import { getLocal, setLocal } from '../session'
import { askPeer } from '../link/ask'
import { currentWorkspace, wsKey } from '../workspace/scope'
import { BASE_SCOPES, DEADLINE_SCOPE, EARLIER_SCOPES, GOOGLE_CLIENT_ID, GOOGLE_ORIGINS, PHOTOS_ADD, PHOTOS_ADD_ORIGIN, SERVICES, WHOLE_DRIVE, type AgentAccess, type GoogleService } from './config'
import { isOn } from '../modules/flags'

/*
 * Signing in with Google, in the browser's own window (chrome.identity.launchWebAuthFlow), so it works in
 * every Chromium browser and with any Google account. Google gives a token for an hour; DevFlow renews it
 * without asking while the person stays signed in to Google, from any part of the extension.
 * The account and which services are on live on this device; the token only in session storage.
 */

export interface GoogleAccount {
  email: string
  name: string | null
  picture: string | null
  /** Services connected on this device. */
  services: GoogleService[]
  /** What agents may do, per service. Missing means 'ask' (read freely, ask before changes). */
  agents: Partial<Record<GoogleService, AgentAccess>>
  /** The permissions Google gave, so a renewal asks for exactly those. Missing on accounts from before this was kept. */
  scopes?: string[]
}
interface Token { value: string; until: number; scopes: string[] }

const ACCOUNT_KEY = 'devflow_google'
const CLIENT_KEY = 'devflow_google_client'
const TOKEN_KEY = 'google_token'

/** Per workspace, like the GitHub sign-in. */
export const GOOGLE_KEY = ACCOUNT_KEY
const stored = (workspace?: string) => getLocal<GoogleAccount | null>(wsKey(ACCOUNT_KEY, workspace), null)
/** The part of the Google module a service is. Contacts and forms have none of their own. */
const PART: Partial<Record<GoogleService, string>> = { gmail: 'google.gmail', calendar: 'google.calendar', drive: 'google.drive', docs: 'google.docs', photos: 'google.photos' }
export const serviceOn = (s: GoogleService, workspace?: string) => isOn(PART[s] ?? 'google', workspace)
/**
 * The account with the services that are connected and turned on in Settings → Modules. What is turned off there is as if
 * it weren't connected, for everything that asks here; the sign-in itself stays as it is stored.
 */
export async function getGoogle(workspace?: string): Promise<GoogleAccount | null> {
  const a = await stored(workspace)
  return a && isOn('google', workspace) ? { ...a, services: a.services.filter(s => serviceOn(s, workspace)) } : null
}
async function saveGoogle(a: GoogleAccount | null) {
  const was = (await stored())?.email ?? null
  await setLocal(wsKey(ACCOUNT_KEY), a)
  void logSignIn('Google', was, a?.email ?? null)
  emitChange('google')
}
/** A client ID of the person's own, set in Settings; otherwise DevFlow's. */
export const getClientId = async () => (await getLocal<string | null>(CLIENT_KEY, null)) || GOOGLE_CLIENT_ID
export const setClientId = (id: string | null) => setLocal(CLIENT_KEY, id?.trim() || null)
export const redirectUrl = () => (typeof chrome !== 'undefined' && chrome.identity ? chrome.identity.getRedirectURL() : '')

const session = () => (typeof chrome !== 'undefined' ? chrome.storage?.session : undefined)
let memoryToken: Token | null = null
async function readToken(): Promise<Token | null> {
  const s = session()
  const key = wsKey(TOKEN_KEY)
  return s ? ((await s.get(key))[key] as Token | undefined) ?? null : memoryToken
}
async function writeToken(t: Token | null) {
  const s = session()
  if (!s) { memoryToken = t; return }
  if (t) await s.set({ [wsKey(TOKEN_KEY)]: t })
  else await s.remove(wsKey(TOKEN_KEY))
}

export class GoogleError extends Error {
  constructor(message: string, readonly code: 'not_connected' | 'reconnect' | 'cancelled' | 'api' | 'setup' = 'api', readonly status?: number) { super(message) }
}

const unique = (list: string[]) => [...new Set(list)]
/** What Google has allowed DevFlow on this account. */
export const grantedScopes = (a: GoogleAccount) => a.scopes ?? unique(a.services.flatMap(s => EARLIER_SCOPES[s] ?? SERVICES[s].scopes))
/** The person let DevFlow see every file in their Drive, not only its own. */
export const seesWholeDrive = (a: GoogleAccount | null | undefined) => !!a && a.services.some(s => s === 'drive' || s === 'docs') && grantedScopes(a).includes(WHOLE_DRIVE)
/** The person let DevFlow add photos to their Google Photos. */
export const addsPhotos = (a: GoogleAccount | null | undefined) => !!a?.services.includes('photos') && PHOTOS_ADD.every(s => grantedScopes(a).includes(s))
/** Connected before DevFlow could do all it does now: Google has to be asked once more. */
export const needsMoreAccess = (a: GoogleAccount | null | undefined, s: GoogleService) => !!a?.services.includes(s) && !SERVICES[s].scopes.every(x => grantedScopes(a).includes(x))

/** One trip to Google's sign-in page; without `interactive`, it must finish without showing anything. */
async function authorize(scopes: string[], opts: { interactive: boolean; hint?: string; choose?: boolean }): Promise<Token> {
  const clientId = await getClientId()
  if (!clientId) throw new GoogleError('DevFlow has no Google client ID yet. Add one in Settings → Connections.', 'setup')
  if (typeof chrome === 'undefined' || !chrome.identity) throw new GoogleError('Google sign-in only works inside the extension.', 'setup')
  const state = crypto.randomUUID()
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: clientId, response_type: 'token', redirect_uri: redirectUrl(), scope: unique([...BASE_SCOPES, ...scopes]).join(' '), state,
    ...(opts.interactive ? (opts.choose ? { prompt: 'select_account consent' } : {}) : { prompt: 'none' }),
    ...(opts.hint ? { login_hint: opts.hint } : {}),
  }).toString()
  let back: string | undefined
  try {
    back = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive: opts.interactive, ...(opts.interactive ? {} : { abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 8000 }) })
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    if (opts.interactive && /cancel|closed|did not approve/i.test(msg)) throw new GoogleError('Google sign-in was cancelled.', 'cancelled')
    // Chrome runs one sign-in at a time, and a window left open from an earlier try still counts.
    if (opts.interactive && /only one web auth flow/i.test(msg)) throw new GoogleError('A Google sign-in window is already open.', 'cancelled')
    throw new GoogleError(opts.interactive ? `Google sign-in didn’t finish: ${msg}` : 'Google needs you to sign in again.', opts.interactive ? 'api' : 'reconnect')
  }
  const got = new URLSearchParams(new URL(back ?? '').hash.slice(1))
  if (got.get('state') !== state) throw new GoogleError('Google’s answer didn’t match the request. Try again.')
  if (got.get('error')) throw new GoogleError(got.get('error') === 'access_denied' ? 'Google access was not allowed.' : `Google said: ${got.get('error')}`, opts.interactive ? 'cancelled' : 'reconnect')
  const value = got.get('access_token')
  if (!value) throw new GoogleError('Google didn’t send a token. Try again.')
  return { value, until: Date.now() + (Number(got.get('expires_in')) || 3600) * 1000 - 60_000, scopes: (got.get('scope') ?? '').split(/\s+/).filter(Boolean) }
}

/** Which of these services a set of granted permissions covers: Google lets a person untick some of them. */
export const splitGranted = (wanted: GoogleService[], granted: string[]) => {
  const covered = (s: GoogleService) => SERVICES[s].scopes.every(x => granted.includes(x))
  return { connected: wanted.filter(covered), missing: wanted.filter(s => !covered(s)) }
}

/**
 * Connect services in one trip to Google (signing in the first time). Must start from a click: it opens
 * Google's window. Connects what the person allowed and returns what they left out; none allowed is an error.
 */
export async function connectGoogle(wanted: GoogleService[], opts: { wholeDrive?: boolean; deadlines?: boolean; addPhotos?: boolean } = {}): Promise<{ connected: GoogleService[]; missing: GoogleService[] }> {
  const off = wanted.find(s => !serviceOn(s))
  if (off) throw new GoogleError(`${SERVICES[off].label} is turned off. Turn it on in Settings → Modules.`, 'setup')
  // The Google API hosts are optional permissions: asked for once, here.
  if (typeof chrome !== 'undefined' && chrome.permissions) {
    const ok = await chrome.permissions.request({ origins: opts.addPhotos ? [...GOOGLE_ORIGINS, PHOTOS_ADD_ORIGIN] : GOOGLE_ORIGINS }).catch(() => false)
    if (!ok) throw new GoogleError('DevFlow needs permission to reach Google to connect it.', 'cancelled')
  }
  const now = await stored()
  const before = now ? grantedScopes(now) : []
  const token = await authorize([...before, ...wanted.flatMap(s => SERVICES[s].scopes), ...(opts.wholeDrive ? [WHOLE_DRIVE] : []), ...(opts.deadlines ? [DEADLINE_SCOPE] : []), ...(opts.addPhotos ? PHOTOS_ADD : [])], { interactive: true, hint: now?.email, choose: !now })
  const { connected, missing } = splitGranted(wanted, token.scopes)
  const scopes = token.scopes.filter(s => s.startsWith('https://www.googleapis.com/auth/') && !/userinfo/.test(s))
  if (!connected.length) throw new GoogleError(`Google didn’t give access to ${wanted.length === 1 ? SERVICES[wanted[0]].label : 'any service'}. Tick the boxes when Google asks.`, 'cancelled')
  const services = [...new Set([...(now?.services ?? []), ...connected])]
  await writeToken(token)
  const me = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${token.value}` } })).json().catch(() => ({}))
  if (now && me.email && me.email !== now.email) {
    // Another account was picked: start over with it, so nothing mixes two accounts.
    await saveGoogle({ email: me.email, name: me.name ?? null, picture: me.picture ?? null, services: connected, agents: {}, scopes })
    return { connected, missing }
  }
  await saveGoogle({ email: me.email ?? now?.email ?? 'Google account', name: me.name ?? now?.name ?? null, picture: me.picture ?? now?.picture ?? null, services, agents: now?.agents ?? {}, scopes })
  if (opts.deadlines && !scopes.includes(DEADLINE_SCOPE)) throw new GoogleError('No calendar access, so due dates stay in DevFlow.', 'cancelled')
  if (opts.addPhotos && !PHOTOS_ADD.every(s => scopes.includes(s))) throw new GoogleError('No access to add photos. You can still pick them.', 'cancelled')
  if (opts.wholeDrive && !scopes.includes(WHOLE_DRIVE)) throw new GoogleError('No access to your whole Drive.', 'cancelled')
  return { connected, missing }
}

/** Turn a service off. The last one also signs out and gives the token back to Google. */
export async function disconnectGoogle(service?: GoogleService) {
  const now = await stored()
  if (!now) return
  const services = service ? now.services.filter(s => s !== service) : []
  if (services.length) {
    // Keep only what the services still on need, and let the old token go: it could do more than that.
    const files = services.some(s => s === 'drive' || s === 'docs')
    const had = grantedScopes(now)
    const needed = unique([...services.flatMap(s => [...SERVICES[s].scopes, ...(EARLIER_SCOPES[s] ?? [])]), ...(files ? [WHOLE_DRIVE] : []), ...(services.includes('calendar') ? [DEADLINE_SCOPE] : []), ...(services.includes('photos') ? PHOTOS_ADD : [])])
    await saveGoogle({ ...now, services, scopes: had.filter(s => needed.includes(s)) })
    await writeToken(null)
    return
  }
  const t = await readToken()
  if (t) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.value)}`, { method: 'POST' }).catch(() => {})
  await writeToken(null)
  await saveGoogle(null)
}

/** Back to only the files DevFlow made. */
export async function leaveWholeDrive() {
  const now = await stored()
  if (!now) return
  await saveGoogle({ ...now, scopes: unique([...grantedScopes(now).filter(s => s !== WHOLE_DRIVE), ...SERVICES.drive.scopes]) })
  await writeToken(null)
}

/** Google turned out not to allow adding photos: ask again the next time. */
export async function forgetPhotosAdd() {
  const now = await stored()
  if (!now) return
  await saveGoogle({ ...now, scopes: grantedScopes(now).filter(s => !PHOTOS_ADD.includes(s)) })
  await writeToken(null)
}

export async function setAgentAccess(service: GoogleService, access: AgentAccess) {
  const now = await stored()
  if (now) await saveGoogle({ ...now, agents: { ...now.agents, [service]: access } })
}
export const agentAccess = (a: GoogleAccount | null, s: GoogleService): AgentAccess => {
  const access = a?.services.includes(s) ? a.agents[s] ?? 'ask' : 'off'
  return access === 'ask' && SERVICES[s].readOnly ? 'read' : access
}

let renewing: Promise<Token> | null = null
/** A working token for a connected service, renewed quietly when it has run out. */
export async function googleToken(service: GoogleService): Promise<string> {
  if (!serviceOn(service) && !((service === 'drive' || service === 'docs') && (serviceOn('drive') || serviceOn('docs')))) throw new GoogleError(`${SERVICES[service].label} is turned off. Turn it on in Settings → Modules.`, 'not_connected')
  const account = await getGoogle()
  // Drive and Docs are turned on separately but are one permission and the same files.
  const files = service === 'drive' || service === 'docs'
  if (!account || !(account.services.includes(service) || (files && account.services.some(s => s === 'drive' || s === 'docs')))) throw new GoogleError(`${SERVICES[service].label} isn’t connected. Connect it in Settings → Connections.`, 'not_connected')
  const t = await readToken()
  const need = [...SERVICES[service].scopes, ...(files && seesWholeDrive(account) ? [WHOLE_DRIVE] : []), ...(service === 'calendar' ? grantedScopes(account).filter(s => s === DEADLINE_SCOPE) : []), ...(service === 'photos' && addsPhotos(account) ? PHOTOS_ADD : [])]
  if (needsMoreAccess(account, service)) throw new GoogleError(`${SERVICES[service].label} needs one more permission from Google. Allow it in DevFlow: open ${SERVICES[service].label}, or Settings → Connections.`, 'reconnect')
  if (t && t.until > Date.now() && need.every(s => t.scopes.includes(s))) return t.value
  renewing ??= authorize(grantedScopes(account), { interactive: false, hint: account.email })
    // This side can't renew it by itself: the other one (the extension, or the desktop app) may have signed in.
    .catch(async e => {
      const theirs = await askPeer('google', { email: account.email, scopes: need }, currentWorkspace())
      if (theirs && theirs.until > Date.now() && need.every(s => theirs.scopes.includes(s))) return theirs
      throw e
    })
    .then(async fresh => { await writeToken(fresh); return fresh })
    .finally(() => { renewing = null })
  return (await renewing).value
}
/** For the other side of the link: a token of this account that this side has or can renew, without asking back. */
export async function ownGoogleToken(email: string, scopes: string[]): Promise<Token | null> {
  const account = await getGoogle()
  if (account?.email.toLowerCase() !== email.toLowerCase()) return null
  const t = await readToken()
  if (t && t.until > Date.now() + 60_000 && scopes.every(s => t.scopes.includes(s))) return t
  const fresh = await authorize(grantedScopes(account), { interactive: false, hint: account.email })
  await writeToken(fresh)
  return scopes.every(s => fresh.scopes.includes(s)) ? fresh : null
}
/** Forget a token Google refused, so the next call renews it. */
export const dropToken = () => writeToken(null)
