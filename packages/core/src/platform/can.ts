/*
 * What the app can do where it runs. The extension can do all of this; a stand-in for `chrome`
 * (apps/*) says at its start what is missing. A module that needs one of these (catalog.ts) isn't there without it.
 */
export type Ability =
  /** A program on this computer: databases, project folders, agents. */
  | 'helper'
  /** Requests to any server, whatever it says about other sites (CORS). */
  | 'anyHost'
  /** Recording what happens in another tab. */
  | 'recordTabs'
  /** Signing in with Google. */
  | 'google'
  /** A number on the toolbar icon, and keys that work outside DevFlow. */
  | 'toolbar'
  /** Work while DevFlow is closed: backups, reminders. */
  | 'whenClosed'

const missing = new Set<Ability>()
export const cannot = (...list: Ability[]) => { for (const a of list) missing.add(a) }
export const can = (a: Ability) => !missing.has(a)

/** Where popups need the person's permission first (a website). Set by the stand-in; elsewhere null. */
export const POPUPS: { current: { state(): 'granted' | 'denied' | 'default'; ask(): Promise<unknown> } | null } = { current: null }
