/*
 * What a module is. A module is a part of DevFlow a person can turn off: it is then hidden everywhere and does no work.
 * What was made with it stays, and is still backed up. This file and catalog.ts are plain data without any of the
 * modules' code, so everything may read them.
 */

import type { Ability } from '../platform/can'

export type ModuleGroup = 'Plan' | 'Write' | 'Every day' | 'Connected' | 'On this computer'

/** The lists a module's things stand in. Each entry is an id, or the start of one with `*` at the end. What several claim is there while one of them is on. */
export interface Owned {
  /** Addresses, without `#/`: `routine/journal`. */
  pages?: string[]
  /** Shortcuts and commands (core/shortcuts/commands.ts). Those that open a page or a settings section go with it. */
  commands?: string[]
  /** Notifications (core/notify/catalog.ts). */
  kinds?: string[]
  /** What agents can call (core/agent/tools.ts). */
  tools?: string[]
  /** Kinds of records (core/model/schemas.ts) that are only its own: what is searched leaves them out. */
  records?: string[]
  /** Sections of Settings (app/nav.ts). */
  settings?: string[]
}

export interface ModuleDef extends Owned {
  /** `routine`, or `routine.journal` for a part of it. */
  id: string
  label: string
  about: string
  /** Of a module, not of a part. */
  group?: ModuleGroup
  /** Doesn't work without these. */
  needs?: string[]
  /** Not there where the app can't do this (platform/can.ts): on the website, without a helper. */
  asks?: Ability
  /** Nothing to do unless one of these is on. */
  oneOf?: string[]
  /** In a workspace several people share: each has their own of it, or they all have the same. */
  scope?: 'personal' | 'shared'
}
