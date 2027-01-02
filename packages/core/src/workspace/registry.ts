import { LOGO_MAX_LENGTH } from '../model/logo'
import { forgetLog } from '../log/log'
import { databaseOf, DEFAULT_WORKSPACE, dropDatabase, keyWorkspace, wsKey } from './scope'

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
  /** One of WORKSPACE_COLORS, or one of the person's own as #rrggbb. */
  color: string
  createdAt: string
  /**
   * The id its backup has, when that isn't its own. Every account's first workspace is `default`, so the first one of
   * another account gets an id of its own here and keeps `default` in its repo, where its other computers look for it.
   */
  backupId?: string
}
/** The id this workspace has in devflow.json. */
export const backupIdOf = (ws: Pick<Workspace, 'id' | 'backupId'>) => ws.backupId ?? ws.id
/** Tells backed-up workspaces apart: by id, and the first ones, which all have the same, by their account too. */
export const identityOf = (backupId: string, account: string) => (backupId === DEFAULT_WORKSPACE ? `${backupId}@${account.toLowerCase()}` : backupId)

export const LIST_KEY = 'devflow_workspaces'
export const ACTIVE_KEY = 'devflow_workspace'
/** The identities of workspaces deleted here: signing in doesn't bring those back by itself. */
const REMOVED_KEY = 'devflow_workspaces_removed'
/** Colours a workspace can have, by their hue. */
export const WORKSPACE_HUES = { blue: 250, violet: 300, green: 155, amber: 65, red: 25, teal: 195, pink: 350, gray: null } as const
export const WORKSPACE_COLORS = Object.keys(WORKSPACE_HUES) as (keyof typeof WORKSPACE_HUES)[]
/** A colour the person picked themselves. */
export const isOwnColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color)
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

export const newWorkspaceId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12)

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
    if (w.logo.image && w.logo.image.length > LOGO_MAX_LENGTH) throw new Error('Too big. Pick a picture under 48 KB.')
    out.logo = { emoji: w.logo.emoji?.trim() || null, image: w.logo.image || null }
  }
  if (w.color !== undefined) out.color = (WORKSPACE_COLORS as string[]).includes(w.color) ? w.color : isOwnColor(w.color) ? w.color.toLowerCase() : 'blue'
  return out
}

/** A new, empty workspace. `id` or `backupId` is given when it comes from a backup made elsewhere. */
export async function createWorkspace(input: { name: string; logo?: WorkspaceLogo; color?: string; id?: string; backupId?: string }): Promise<Workspace> {
  const list = await listWorkspaces()
  if (input.id && list.some(w => w.id === input.id)) throw new Error('That workspace is already on this computer.')
  const used = new Set(list.map(w => w.color))
  const ws: Workspace = {
    id: input.id ?? newWorkspaceId(),
    name: 'Workspace', logo: {}, color: WORKSPACE_COLORS.find(c => c !== 'gray' && !used.has(c)) ?? 'gray', createdAt: new Date().toISOString(),
    ...tidy({ name: input.name, logo: input.logo ?? {}, ...(input.color ? { color: input.color } : {}) }),
    ...(input.backupId ? { backupId: input.backupId } : {}),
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

export const removedHere = () => read<string[]>(REMOVED_KEY, [])
/** It is wanted here again. */
export const forgetRemoved = async (identity: string) => write(REMOVED_KEY, (await removedHere()).filter(r => r !== identity))

/** Keys in chrome.storage.local that each workspace has its own of; deleting a workspace removes its ones. */
export const WORKSPACE_LOCAL_KEYS = ['devflow_auth', 'devflow_google', 'devflow_sync_minutes', 'devflow_sync_state', 'devflow_deadline_calendar', 'devflow_file_store', 'devflow_bring_in', 'devflow_api']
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
 * Google stay, so it can be restored. The last workspace can't be deleted. `next` opens if this one was open.
 */
export async function deleteWorkspace(id: string, next?: string) {
  const list = await listWorkspaces()
  if (!list.some(w => w.id === id)) return
  if (list.length === 1) throw new Error('This is the only workspace. Make another one before deleting it.')
  const rest = list.filter(w => w.id !== id)
  const wasActive = (await activeWorkspaceId()) === id
  const config = await databaseOf(id).backup.get('backup').catch(() => undefined)
  if (config) await write(REMOVED_KEY, [...new Set([...await removedHere(), identityOf(backupIdOf(list.find(w => w.id === id)!), config.account ?? config.owner)])])
  await save(rest)
  const s = local()
  await handOverAuth(id)
  if (s) await s.remove(WORKSPACE_LOCAL_KEYS.map(k => wsKey(k, id)))
  if (typeof chrome !== 'undefined' && chrome.storage?.session) await chrome.storage.session.remove(WORKSPACE_SESSION_KEYS.map(k => wsKey(k, id)))
  await dropDatabase(id)
  await forgetLog(id)
  // Last: pages reload when the active workspace changes, and this page may be one of them.
  if (wasActive) await switchWorkspace(next ?? rest[0].id)
}

/**
 * Everything in a workspace goes from this computer, and it starts again: same name and look, still signed in to GitHub.
 * It gets another id, as with its own its backup, or a computer it is linked to, would bring everything back. `next` is
 * that id when all computers start again together: the same one on each.
 */
export async function emptyWorkspace(id: string, next = newWorkspaceId()): Promise<Workspace> {
  const list = await listWorkspaces(), was = list.find(w => w.id === id)
  if (!was) throw new Error('That workspace is gone.')
  const there = list.find(w => w.id === next)
  if (there) { await deleteWorkspace(id, next); return there }
  const { backupId: _, ...look } = was
  const fresh: Workspace = { ...look, id: next, createdAt: new Date().toISOString() }
  const s = local(), key = wsKey('devflow_auth', id), auth = s && ((await s.get(key))[key] as { sameAs?: string } | undefined)
  // It shares the sign-in, and gets it when the old one goes (handOverAuth).
  if (auth) await s.set({ [wsKey('devflow_auth', fresh.id)]: { sameAs: auth.sameAs ?? id } })
  await save(list.flatMap(w => (w.id === id ? [w, fresh] : [w])))
  await deleteWorkspace(id, fresh.id)
  return fresh
}

/** The colour of a workspace, as CSS. */
export function workspaceColor(w: Pick<Workspace, 'color'>) {
  if (isOwnColor(w.color)) return w.color
  const hue = WORKSPACE_HUES[w.color as keyof typeof WORKSPACE_HUES]
  return hue === null || hue === undefined ? 'oklch(0.55 0.015 260)' : `oklch(0.6 0.14 ${hue})`
}

/** What is written on that colour. The ones to choose from all carry white; a light one of the person's own needs dark. */
export function workspaceInk({ color }: Pick<Workspace, 'color'>): 'light' | 'dark' {
  if (!isOwnColor(color)) return 'light'
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  // Above this, white has less than 3:1.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? 'dark' : 'light'
}
