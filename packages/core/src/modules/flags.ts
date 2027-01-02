import { getKV } from '../database/db'
import { settingsFile } from '../storage/settingsFile'
import { currentWorkspace } from '../workspace/scope'
import { can } from '../platform/can'
import { MODULE, MODULES, ownersOf, parentOf } from './catalog'
import type { Owned } from './types'

/*
 * Which modules are on, per workspace. Only what the person chose is stored, so a new module starts on. `isOn` answers
 * at once from what was read last: pages read it before they first render and again on every change (app/App.tsx), the
 * worker before each round of work.
 */

export type Choices = Record<string, boolean>
/** In kv, and in the backup as modules.json. */
export const MODULES_KEY = 'modules'
export const MODULES_PATH = 'modules.json'
export interface ModulePrefs { choices: Choices }
/** Ids this version doesn't know are kept: another computer may have a newer one. */
export const readModulePrefs = (raw: unknown): ModulePrefs => {
  const given = (raw as ModulePrefs | null)?.choices
  return { choices: given && typeof given === 'object' ? Object.fromEntries(Object.entries(given).filter(([, v]) => typeof v === 'boolean')) : {} }
}
export const getChoices = async () => readModulePrefs(await getKV<unknown>(MODULES_KEY, null)).choices
export const { file: modulesFile, take: takeModules } = settingsFile(MODULES_KEY, readModulePrefs)

/** The ids that are on: chosen or left alone, with what they are part of and all they need. */
export function resolve(choices: Choices): ReadonlySet<string> {
  const known = new Map<string, boolean>()
  const on = (id: string): boolean => {
    const had = known.get(id)
    if (had !== undefined) return had
    const def = MODULE.get(id), parent = parentOf(id)
    if (!def) return true
    known.set(id, true) // two that need each other
    const is = choices[id] !== false && (!def.asks || can(def.asks)) && (!parent || on(parent)) && (def.needs ?? []).every(on) && (!def.oneOf || def.oneOf.some(on))
    known.set(id, is)
    return is
  }
  return new Set(MODULES.filter(m => on(m.id)).map(m => m.id))
}

const read = new Map<string, { text: string; on: ReadonlySet<string>; version: number }>()
/** Read the choices of the workspace being worked in. The number goes up when they changed. */
export async function loadFlags(): Promise<number> {
  const ws = currentWorkspace(), choices = await getChoices(), text = JSON.stringify(choices)
  const had = read.get(ws)
  if (had?.text === text) return had.version
  const version = (had?.version ?? 0) + 1
  read.set(ws, { text, on: resolve(choices), version })
  return version
}
/** Tests: as a page that has read nothing yet. */
export const forgetFlags = () => { read.clear(); unread = null }

/** Before anything was read: everything there can be here. */
let unread: ReadonlySet<string> | null = null
/** Is a module or part on? */
export const isOn = (id: string, workspace = currentWorkspace()) => (read.get(workspace)?.on ?? (unread ??= resolve({}))).has(id)
/** Does this page, command, notification, tool or settings section belong to something that is on, or to DevFlow itself? */
export const shows = (list: keyof Owned, id: string) => {
  // What opens a tab of a project belongs to that tab's module, but there is no tab without projects.
  if (list === 'commands' && id.startsWith('project.') && !isOn('projects')) return false
  const owners = ownersOf(list, id); return !owners.length || owners.some(o => isOn(o))
}

/** To start from: which modules are off. Parts are left as they are. */
export const PRESETS: { id: string; label: string; about: string; off: string[] }[] = [
  { id: 'all', label: 'Everything', about: 'All there is.', off: [] },
  { id: 'developer', label: 'Developer', about: 'Projects, code, GitHub and agents.', off: ['routine', 'expenses', 'google'] },
  { id: 'personal', label: 'Personal', about: 'Tasks, notes, your day, money and Google.',
    off: ['projects', 'roadmap', 'handoffs', 'deployments', 'snippets', 'skills', 'github', 'data', 'api', 'local', 'agents', 'inspect', 'capture'] },
]
export const choicesOf = (preset: (typeof PRESETS)[number]): Choices => Object.fromEntries(MODULES.filter(m => !parentOf(m.id)).map(m => [m.id, !preset.off.includes(m.id)]))
/** The one the modules are as now, if any. */
export const presetNow = (choices: Choices) => PRESETS.find(p => Object.entries(choicesOf(p)).every(([id, on]) => (choices[id] ?? true) === on))?.id ?? null

/** The modules, not their parts, that go off with this one because they need it. */
export function goesWith(id: string, choices: Choices): string[] {
  const now = resolve(choices), then = resolve({ ...choices, [id]: false })
  return [...now].filter(m => m !== id && !then.has(m) && !parentOf(m))
}
/** What has to be on for this one to be, and isn't. */
export function alsoOn(id: string, choices: Choices): string[] {
  const now = resolve(choices), out = new Set<string>()
  const walk = (at: string) => { for (const need of [...(MODULE.get(at)?.needs ?? []), ...(MODULE.get(at)?.oneOf?.some(m => now.has(m)) === false ? [MODULE.get(at)!.oneOf![0]] : []), ...(parentOf(at) ? [parentOf(at)!] : [])]) if (!now.has(need) && !out.has(need)) { out.add(need); walk(need) } }
  walk(id)
  return [...out]
}
