import { isOn } from '@devflow/core/modules/flags'
import type { UiPart } from './parts'

/*
 * What the modules that this app has give to its pages. The app says which there are, once, before anything is shown
 * (mount.tsx); nothing here knows a module by name. Until then all of it is empty, so read it when it is needed, not
 * while a file loads.
 */

type Lists = 'settingsFind' | 'home' | 'corner' | 'taskActions' | 'search' | 'projectData' | 'projectTabs' | 'allPages' | 'folderActions' | 'online' | 'overview' | 'taskFacts' | 'linkedFile' | 'details' | 'searchMore' | 'homeSide' | 'homeMore' | 'homeWide' | 'projectHead' | 'projectAside' | 'projectActions' | 'projectCode' | 'projectFolder' | 'taskMenu' | 'environmentUse' | 'deployment'
type Given<K extends keyof UiPart> = NonNullable<UiPart[K]>

let parts: UiPart[] = []
export const modulePages: Given<'pages'> = {}
export const moduleOnePage: Given<'onePage'> = {}
export const modulePhonePages: Given<'phonePages'> = {}
export const moduleCommands: Given<'commands'> = {}
export const moduleWindows: Given<'windows'> = {}
export const moduleSettings: Given<'settings'> = {}

export function registerModules(list: UiPart[]) {
  parts = list
  for (const p of list) {
    Object.assign(modulePages, p.pages)
    Object.assign(moduleOnePage, p.onePage)
    Object.assign(modulePhonePages, p.phonePages)
    Object.assign(moduleCommands, p.commands)
    Object.assign(moduleWindows, p.windows)
    Object.assign(moduleSettings, p.settings)
  }
}

/** All that the modules that are on give of one kind. */
export const every = <K extends Lists>(what: K) => parts.flatMap(p => (p[what] ?? []) as Given<K>[number][]).filter(x => isOn(x.module))
