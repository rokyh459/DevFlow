import Dexie, { type Table } from 'dexie'
import type { KV, NotificationRow } from './db'

/*
 * What belongs to no one workspace: the notifications of all of them, in one list, and where the pollers of
 * accounts that several workspaces share stopped (`kv`). On this device only; never backed up.
 */
export class SharedDB extends Dexie {
  notifications!: Table<NotificationRow, string>
  kv!: Table<KV, string>
  constructor(name = 'devflow-shared') {
    super(name)
    this.version(1).stores({ notifications: 'id, at, read, dedupeKey, ref, kind, *workspaceIds', kv: 'key' })
  }
}

export let shared = new SharedDB()
/** Tests use a fresh one per case. */
export const useSharedDatabase = (next: SharedDB) => { shared = next }

export const getSharedKV = async <T>(key: string, fallback: T): Promise<T> => ((await shared.kv.get(key))?.value as T) ?? fallback
export const setSharedKV = (key: string, value: unknown) => shared.kv.put({ key, value })
