import { LOGO_MAX_LENGTH } from '../model/logo'
import { DEFAULT_WORKSPACE, dropDatabase, keyWorkspace, wsKey } from './scope'

/*
 * The workspaces on this computer, in chrome.storage.local. Each has its own database, GitHub and Google sign-ins
 * and backup repo; two may use the same accounts. The list is per computer: a workspace comes to another one by
 * restoring its backup there (devflow.json in the repo carries its id, name, logo and colour).
 */

export interface WorkspaceLogo {
  /** One emoji, or none for the first letter of the name. */
  emoji?: string | null
  /** A small picture, as a data URL. Takes the place of the emoji. */
  image?: string | null
}
export interface Workspace {
  id: string
  name: string
  logo: WorkspaceLogo
  /** One of WORKSPACE_COLORS. */
  color: string
  createdAt: string
}

export const LIST_KEY = 'devflow_workspaces'
export const ACTIVE_KEY = 'devflow_workspace'
/** Colours a workspace can have, by their hue. */
export const WORKSPACE_HUES = { blue: 250, violet: 300, green: 155, amber: 65, red: 25, teal: 195, pink: 350, gray: null } as const
export const WORKSPACE_COLORS = Object.keys(WORKSPACE_HUES) as (keyof typeof WORKSPACE_HUES)[]
/** Pictures bigger than this go into every backup commit's devflow.json: kept small. */

const PERSONAL: Workspace = { id: DEFAULT_WORKSPACE, name: 'Personal', logo: {}, color: 'blue', createdAt: '2024-01-01T00:00:00.000Z' }

const local = () => (typeof chrome !== 'undefined' ? chrome.storage?.local : undefined)
/** Outside the extension (tests), the list lives in memory. */
let memory: Record<string, unknown> = {}
async function read<T>(key: string, fallback: T): Promise<T> {
  const s = local()
  return s ? ((await s.get(key))[key] as T | undefined) ?? fallback : (memory[key] as T | undefined) ?? fallback
}
async function write(key: string, value: unknown) {
  const s = local()
  if (s) await s.set({ [key]: value })
  else memory[key] = value
}
/** Tests: start again. */
export const resetWorkspaces = () => { memory = {} }

/** Every workspace, the first one first. There is always at least one. */
export async function listWorkspaces(): Promise<Workspace[]> {
  const list = await read<Workspace[]>(LIST_KEY, [])
  return list.length ? list : [PERSONAL]
}
export const getWorkspace = async (id: string) => (await listWorkspaces()).find(w => w.id === id) ?? null

export async function activeWorkspaceId(): Promise<string> {
  const [id, list] = await Promise.all([read<string | null>(ACTIVE_KEY, null), listWorkspaces()])
  return list.some(w => w.id === id) ? id! : list[0].id
}
export const activeWorkspace = async () => (await getWorkspace(await activeWorkspaceId()))!

/** Every page of DevFlow reloads into it (they follow ACTIVE_KEY). */
export const switchWorkspace = (id: string) => write(ACTIVE_KEY, id)

const save = (list: Workspace[]) => write(LIST_KEY, list)

export function slugOf(name: string) {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace'
}

const tidy = (w: Partial<Pick<Workspace, 'name' | 'logo' | 'color'>>) => {
  const out: Partial<Workspace> = {}
  if (w.name !== undefined) {
    const name = w.name.trim().replace(/\s+/g, ' ')
    if (!name) throw new Error('A workspace needs a name.')
    if (name.length > 60) throw new Error('Keep the name under 60 characters.')
    out.name = name
  }
  if (w.logo !== undefined) {
    if (w.logo.image && w.logo.image.length > LOGO_MAX_LENGTH) throw new Error('That picture is too big. Pick one under 48 KB, or an emoji.')
    out.logo = { emoji: w.logo.emoji?.trim() || null, image: w.logo.image || null }
  }
  if (w.color !== undefined) out.color = (WORKSPACE_COLORS as string[]).includes(w.color) ? w.color : 'blue'
  return out
}

/** A new, empty workspace. `id` is given when it comes from a backup made elsewhere. */
export async function createWorkspace(input: { name: string; logo?: WorkspaceLogo; color?: string; id?: string }): Promise<Workspace> {
  const list = await listWorkspaces()
  if (input.id && list.some(w => w.id === input.id)) throw new Error('That workspace is already on this computer.')
  const used = new Set(list.map(w => w.color))
  const ws: Workspace = {
    id: input.id ?? crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    name: 'Workspace', logo: {}, color: WORKSPACE_COLORS.find(c => c !== 'gray' && !used.has(c)) ?? 'gray', createdAt: new Date().toISOString(),
    ...tidy({ name: input.name, logo: input.logo ?? {}, ...(input.color ? { color: input.color } : {}) }),
  }
  if (list.some(w => w.name.toLowerCase() === ws.name.toLowerCase())) throw new Error(`There is already a workspace called ${ws.name}.`)
  await save([...list, ws])
  return ws
}

export async function updateWorkspace(id: string, patch: Partial<Pick<Workspace, 'name' | 'logo' | 'color'>>): Promise<Workspace> {
  const list = await listWorkspaces()
  const found = list.find(w => w.id === id)
  if (!found) throw new Error('That workspace is gone.')
  const next = { ...found, ...tidy(patch) }
  if (list.some(w => w.id !== id && w.name.toLowerCase() === next.name.toLowerCase())) throw new Error(`There is already a workspace called ${next.name}.`)
  await save(list.map(w => (w.id === id ? next : w)))
  return next
}

/** Keys in chrome.storage.local that each workspace has its own of; deleting a workspace removes its ones. */
export const WORKSPACE_LOCAL_KEYS = ['devflow_auth', 'devflow_google', 'devflow_sync_minutes', 'devflow_sync_state', 'devflow_deadline_calendar', 'devflow_file_store']
export const WORKSPACE_SESSION_KEYS = ['google_token']

/**
 * A workspace is about to lose its GitHub sign-in (signed out, or deleted). Workspaces that used it get it: the first
 * one keeps it, the others point there.
 */
export async function handOverAuth(id: string) {
  const s = local()
  if (!s) return
  const own = wsKey('devflow_auth', id)
  const auth = (await s.get(own))[own] as { sameAs?: string } | undefined
  const users: string[] = []
  for (const w of await listWorkspaces()) {
    const key = wsKey('devflow_auth', w.id)
    if (w.id !== id && ((await s.get(key))[key] as { sameAs?: string } | undefined)?.sameAs === id) users.push(key)
  }
  if (!users.length) return
  if (!auth) await s.remove(users)
  else if (auth.sameAs) await s.set(Object.fromEntries(users.map(key => [key, { sameAs: auth.sameAs }])))
  else await s.set({ ...Object.fromEntries(users.map(key => [key, { sameAs: keyWorkspace(users[0], 'devflow_auth') }])), [users[0]]: auth })
}

/**
 * Delete a workspace from this computer: its database, sign-ins and timers. Its backup repo and what it made in
 * Google stay, so it can be restored. The last workspace can't be deleted.
 */
export async function deleteWorkspace(id: string) {
  const list = await listWorkspaces()
  if (!list.some(w => w.id === id)) return
  if (list.length === 1) throw new Error('This is the only workspace. Make another one before deleting it.')
  const rest = list.filter(w => w.id !== id)
  const wasActive = (await activeWorkspaceId()) === id
  await save(rest)
  const s = local()
  await handOverAuth(id)
  if (s) await s.remove(WORKSPACE_LOCAL_KEYS.map(k => wsKey(k, id)))
  if (typeof chrome !== 'undefined' && chrome.storage?.session) await chrome.storage.session.remove(WORKSPACE_SESSION_KEYS.map(k => wsKey(k, id)))
  await dropDatabase(id)
  // Last: pages reload when the active workspace changes, and this page may be one of them.
  if (wasActive) await switchWorkspace(rest[0].id)
}

/** The colour of a workspace, as CSS. */
export function workspaceColor(w: Pick<Workspace, 'color'>) {
  const hue = WORKSPACE_HUES[w.color as keyof typeof WORKSPACE_HUES]
  return hue === null || hue === undefined ? 'oklch(0.55 0.015 260)' : `oklch(0.6 0.14 ${hue})`
}

/** A repo picked to restore into a workspace that has just been made for it; its backup setup reads it once. */
export const RESTORE_KEY = 'devflow_restore'

/**
 * Restore a backup made elsewhere as a workspace here, with the id, name and look it has there, so both computers
 * back up to the same repo as the same workspace. `from`, a workspace just made and still empty, hands over its
 * GitHub sign-in and goes away.
 */
export async function restoreWorkspace(from: string, repo: string, meta: { id: string; name: string; emoji?: string | null; image?: string | null; color?: string }) {
  const list = await listWorkspaces()
  if (list.some(w => w.id === meta.id)) throw new Error(`${meta.name} is already on this computer.`)
  // The name may be taken here by the empty workspace itself, or another: the restored one gets a free one.
  let name = meta.name
  for (let n = 2; list.some(w => w.id !== from && w.name.toLowerCase() === name.toLowerCase()); n++) name = `${meta.name} ${n}`
  const s = local()
  const fromAuth = wsKey('devflow_auth', from)
  const auth = s ? (await s.get(fromAuth))[fromAuth] : null
  if (list.find(w => w.id === from)?.name.toLowerCase() === name.toLowerCase()) await updateWorkspace(from, { name: `${name} (empty)` })
  const ws = await createWorkspace({ id: meta.id, name, logo: { emoji: meta.emoji ?? null, image: meta.image ?? null }, color: meta.color })
  if (s && auth) await s.set({ [wsKey('devflow_auth', ws.id)]: auth, [wsKey(RESTORE_KEY, ws.id)]: repo })
  await switchWorkspace(ws.id)
  if (from !== DEFAULT_WORKSPACE || list.length > 1) await deleteWorkspace(from).catch(() => {})
  return ws
}
