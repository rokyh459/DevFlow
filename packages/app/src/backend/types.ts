import type { ComponentType } from 'react'
import type { Entry } from '@devflow/core/backend'
import type { Workspace } from '@devflow/core/workspace/registry'

type Load<P = object> = () => Promise<ComponentType<P>>
/** What a backend shows of itself, with all of its code behind an import(). */
export interface Screens {
  /** One for each way in that isn't 'in'. */
  entry: Record<Exclude<Entry, 'in'>, Load>
  /** Said in the toolbar popup, where nobody can sign in. */
  about: string
  /** After a sign-in: the account's workspaces that aren't on this device. */
  otherWorkspaces(): Promise<{ added: Workspace[]; fill(): Promise<string | null> }>
  addWorkspace(how: 'new' | 'connect'): Promise<unknown>
  /** Its sections of Settings, by the id they have there. */
  settings: Record<'account' | 'backup', Load>
  /** What those two are called. */
  settingNames: Record<'account' | 'backup', string>
  /** Its rows among the accounts of a workspace. */
  workspaceRows: Load
}
