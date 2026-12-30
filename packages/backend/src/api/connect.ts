import { ulid } from 'ulid'
import { BRING_IN_KEY, getLocal, setLocal } from '@devflow/core/session'
import { createWorkspace, getWorkspace, listWorkspaces, type Workspace } from '@devflow/core/workspace/registry'
import { currentWorkspace, databaseOf, wsKey } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import { requestBackup } from '../shared/request'
import { getApiAuth, setApiAuth, STATE_KEY, tokenInUse, type ApiAuth, type ApiState } from './account'
import { api, signIn, signOut } from './client'
import type { ApiWorkspace } from './contract'
import { markAll } from './outbox'

/* Which workspace here is which one on the server. */

const deviceName = () => (document.documentElement.dataset.platform === 'desktop' ? 'Desktop app' : document.documentElement.dataset.platform === 'web' ? 'Browser tab' : 'Chrome extension')
export async function signInHere(email: string, code: string) {
  const auth: ApiAuth = await signIn(email.trim().toLowerCase(), code.trim(), deviceName())
  // Before the sign-in: pages act on that at once.
  await setLocal(wsKey(BRING_IN_KEY), true)
  await setApiAuth(auth)
}
/** Only this workspace, unless it was the last one signed in with it: then the server forgets this device too. */
export async function signOutHere() {
  const auth = await getApiAuth()
  await setApiAuth(null)
  if (auth && !(await tokenInUse(auth.token))) await signOut(auth.token).catch(() => {})
}

const stateOf = async (id: string) => (await databaseOf(id).kv.get(STATE_KEY))?.value as ApiState | undefined
/** The account's workspaces that no workspace here stands for. */
export async function notHere(auth: ApiAuth): Promise<ApiWorkspace[]> {
  const [{ workspaces }, here] = await Promise.all([api(auth.token).workspaces(), Promise.all((await listWorkspaces()).map(w => stateOf(w.id)))])
  return workspaces.filter(w => !here.some(s => s?.workspace === w.id && s.account === auth.account.email))
}

const hold = (id: string, auth: ApiAuth, workspace: string) =>
  databaseOf(id).kv.put({ key: STATE_KEY, value: { workspace, account: auth.account.email, cursor: null, at: null, error: null } satisfies ApiState })

/** The open workspace becomes this one on the server, or a new one there. What is here already joins it. */
export async function connectHere(to: ApiWorkspace | null) {
  const auth = await getApiAuth(), ws = await getWorkspace(currentWorkspace())
  if (!auth) throw new Error('Sign in first.')
  const there = to ?? await addThere(auth, ws)
  await db.syncBase.clear()
  await markAll()
  await hold(currentWorkspace(), auth, there.id)
  requestBackup().catch(() => {})
}
/** The id is kept until the server has answered, so a second try doesn't make a second one. */
async function addThere(auth: ApiAuth, ws: Workspace | null) {
  const KEY = `api:new:${ws?.id ?? ''}`, kv = databaseOf(ws?.id ?? currentWorkspace()).kv
  const id = (await kv.get(KEY))?.value as string | undefined ?? ulid()
  await kv.put({ key: KEY, value: id })
  const made = await api(auth.token).addWorkspace({ id, name: ws?.name ?? 'Personal', emoji: ws?.logo.emoji ?? null, color: ws?.color ?? null })
  await kv.delete(KEY)
  return made
}
/** One just made here, with the sign-in of the open one. */
export async function addNew(ws: Workspace) {
  const auth = await getApiAuth()
  if (!auth) throw new Error('Sign in first.')
  await hold(ws.id, auth, (await addThere(auth, ws)).id)
  await setApiAuth(auth, ws.id)
}

/** One from the server, as a workspace of its own here. Its contents come with its first sync. */
export async function bring(there: ApiWorkspace, auth: ApiAuth): Promise<Workspace> {
  const names = new Set((await listWorkspaces()).map(w => w.name.toLowerCase()))
  let name = there.name.slice(0, 55)
  for (let n = 2; names.has(name.toLowerCase()); n++) name = `${there.name.slice(0, 55)} ${n}`
  const ws = await createWorkspace({ name, logo: { emoji: there.emoji }, ...(there.color ? { color: there.color } : {}) })
  await hold(ws.id, auth, there.id)
  await setApiAuth(auth, ws.id)
  return ws
}
export async function fill(added: Workspace[]): Promise<string | null> {
  let problem: string | null = null
  for (const ws of added) {
    const r = await requestBackup(ws.id).catch(e => ({ ok: false as const, error: (e as Error).message }))
    if (!r?.ok) problem ??= `${ws.name}: ${r?.error ?? 'no answer.'}`
  }
  return problem
}
/** After a sign-in, once: the account's other workspaces come in too. */
export async function bringInOthers(): Promise<Workspace[]> {
  const key = wsKey(BRING_IN_KEY)
  if (!(await getLocal(key, false))) return []
  const auth = await getApiAuth()
  if (!auth) return []
  const added: Workspace[] = []
  for (const w of await notHere(auth)) added.push(await bring(w, auth))
  await setLocal(key, null)
  return added
}
