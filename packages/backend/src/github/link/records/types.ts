import type { DevFlowDB } from '@devflow/core/database/db'
import type { EntityRecord } from '@devflow/core/model/schemas'
import type { Gone } from '../../../shared/places'
import type { Workspace } from '@devflow/core/workspace/registry'

export type Row = unknown
export interface Item {
  key: string
  row: Row | null
  /** To the app: what the sender started from, as a whole and as a hash. */
  base?: Row
  was?: string | null
  /** First meeting: this version isn't in the backup, so it isn't dropped without asking. */
  unsaved?: boolean
  /** The app couldn't read it; it stays only where it is. */
  refused?: boolean
}
export type Msg = { type: 'rec'; ws: string } & (
  | { op: 'hello'; shape: string; id: string | null; have: [string, string][] }
  | { op: 'welcome'; id: string; fresh: boolean }
  | { op: 'rows'; rows: Item[] }
  | { op: 'ready' } | { op: 'old' } | { op: 'again' }
  | { op: 'push'; rows: Item[] }
  | { op: 'pushed'; rows: Item[] }
  | { op: 'backed'; config: BackedUp; shas: Record<string, string> })
export interface BackedUp { owner: string; repo: string; branch: string; lastCommit: string | null; lastSyncAt: string; lastPushedAt: string | null }

export interface Base { hash: string; value?: Row }
export interface Tx {
  all(table: string): Promise<[string, Row][]>
  get(key: string): Promise<Row | null>
  put(key: string, row: Row | null): Promise<void>
  bases(): Promise<Map<string, Base>>
  base(key: string): Promise<Base | undefined>
  setBase(key: string, base: Base | null): Promise<void>
  clearBases(): Promise<void>
  /** Which data this is; another after it was wiped. */
  id(): Promise<string>
  peer(next?: string): Promise<string | null>
  /** Is this version of a record in the backup? */
  saved(key: string, row: Row): Promise<boolean>
}
export interface Store { tables: string[]; run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }

/* ── The exchange ── */

export interface RecordsEnv {
  role: 'app' | 'extension'
  /** Something came over the link and was written here. The views follow the database by themselves. */
  took(workspace: string, tables: string[]): void
  /** Two records may have the same number or key, or be in something the other side deleted for good (`gone`). */
  settle?(workspace: string, gone: Gone): Promise<void>
  /** The extension: the app backed up. */
  backed?(workspace: string, config: BackedUp, shas: Record<string, string>): void
  /** The other side is here and in step (`on`), here with records of another version (`old`), or not here. */
  state?(s: 'on' | 'old' | null): void
  database?(workspace: string): DevFlowDB
  area?: chrome.storage.StorageArea
  workspaces?(): Promise<Workspace[]>
  removeWorkspace?(id: string): Promise<void>
}

export interface ClientSide {
  ready: boolean
  hashes: Map<string, string>
  dirty: Set<string>
  pending: Map<string, Row | null> | null
  refused: Map<string, string>
  /** What the app deleted for good, until it is settled. */
  gone: Map<string, EntityRecord>
}
export interface Peer {
  send(m: Msg): void
  /** The app: by workspace, what the extension has. */
  seen: Map<string, { id: string; hashes: Map<string, string> }>
  /** The extension: by workspace. */
  mine: Map<string, ClientSide>
}

/** Soon enough to look like at once, late enough to take the writes of one action together. */
export const PAUSE = 40
/** Rows go in messages of about this many characters, so a big database shows up bit by bit. */
export const BATCH = 400_000

/** What the two halves of the exchange share. */
export interface Exchange {
  env: RecordsEnv
  peers: Set<Peer>
  databases(ws: string): DevFlowDB
  listWorkspaces(): Promise<Workspace[]>
  storeOf(ws: string): Promise<Store | null>
}
