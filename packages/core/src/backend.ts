import type { NotifyInput } from './notify/notify'
import type { Journal } from './actions/registry'
import type { Asks } from './link/ask'
import type { Doc, Note } from './model/schemas'

/*
 * What DevFlow asks of the place it keeps everything in. There is one in a build: the line in index.ts picks it, and
 * the other isn't in the build at all. Everything is read and written in the database on this device whichever it is;
 * a backend says who the person is and brings this device and the others in step.
 *
 * It has two parts, so that nobody loads what they don't use: `backend` for everyone and `worker` for what runs in the
 * background. Its pages are the app's: `screens`, in packages/app/src/backend.
 */

/** Who is signed in to DevFlow. `login` is the name their changes carry. */
export interface Account { login: string; name: string | null; avatarUrl: string | null }

export interface SyncResult { pulled: number; pushed: number; conflicts: number; rejected: number }
export type SyncAnswer = { ok: true; result: SyncResult } | { ok: false; error: string }
export interface SyncState {
  running: boolean
  /** Changes made here haven't been sent yet. */
  waiting: boolean
  /** When the next sync is due; null while that isn't known. */
  nextAt: number | null
}
/** How syncing stands, as kept in the database, so a live query can follow it. */
export interface SyncStatus {
  /** Where to, in a few words for a tooltip. */
  place: string
  /** The last time all was in step. */
  at: string | null
  error: string | null
  paused: boolean
}
/** What a page shows: the app, the sign-in, or a question first (signed in as someone else than before). */
export type Entry = 'in' | 'signin' | 'changed'

export interface Backend {
  id: string
  /** Told of every write, inside its transaction. Only for a backend that sends changes one by one. */
  journal?: Journal
  account(workspace?: string): Promise<Account | null>
  /** Is this the key in chrome.storage.local that says who is signed in, in any workspace? */
  isAccountKey(key: string): boolean
  /** Reads only the database, so it can be followed. */
  entry(account: Account | null): Promise<Entry>
  /** Null while syncing isn't set up. Reads only the database, so it can be followed. */
  status(): Promise<SyncStatus | null>
  /** Of these files (`files/<id>.<ext>`), is any not sent yet? */
  unsent(paths: string[]): Promise<boolean>
  /** From a page: asks the background to sync now. */
  syncNow(workspace?: string): Promise<SyncAnswer>
  syncState(): Promise<SyncState>
  /** Earlier versions of a doc or a note, the newest first, and the text of one. */
  versions(type: 'doc' | 'note', record: Doc | Note): Promise<{ id: string; date: string }[]>
  versionText(type: 'doc' | 'note', record: Doc | Note, id: string): Promise<string>
  /**
   * Tells the person's other devices to delete the workspace being worked in, when they next sync. Here it is deleted after
   * that. `next`: the id of the empty one that takes its place on all of them. Missing where devices can't be told.
   */
  deleteEverywhere?(next?: string): Promise<void>
  /** The workspace got another name. `renamed`: what was renamed with it, if anything. */
  workspaceRenamed(): Promise<{ renamed: string | null; error?: string }>
}

/** Runs in the background only, in the workspace being worked in unless it says otherwise. */
export interface BackendWorker {
  /** Signed in and set up. */
  canSync(): Promise<boolean>
  /** Syncs now, whatever the schedule says. One at a time: a second call joins the first. */
  sync(): Promise<SyncResult>
  /** The same, unless another DevFlow on this computer does it for both. */
  syncForBoth(): Promise<SyncResult>
  state(): Promise<SyncState>
  /** Another DevFlow on this computer syncs for both, and how that stands. Null when it doesn't. */
  elsewhere(): Promise<SyncState | null>
  /** Has all that other devices sent, also when a sync was already running. */
  catchUp(): Promise<void>
  /** Something that is synced changed here. `later`: called from inside a write, so what it starts goes through a timer. */
  changed(later?: boolean): Promise<void>
  /** Each minute. */
  syncIfDue(): Promise<void>
  /** DevFlow opened. */
  opened(): Promise<void>
  /** Everything is closing: in every workspace, what waits is sent now. */
  leaving(): Promise<void>
  /** A key in chrome.storage.local changed that sets when to sync. */
  storageChanged(key: string): Promise<void>
  /** What it has to tell: that syncing fails, or that something changed in two places. */
  notices(): Promise<NotifyInput[]>
  /** The desktop app and the extension on one computer, kept in step without the network. */
  link: {
    /** As the worker starts. `took` is told what came over it, after it was written. */
    start(took: (workspace: string, tables: string[]) => void): void
    /** Connects if there is another side. Safe to call often. */
    connect(): Promise<void>
    /** The desktop app's side of it. `publish`: what an extension should find when the app isn't running. */
    appSide(publish: (items: unknown) => void): AppLink
  }
}

export interface AppLink {
  /** What it can answer the extension, by question (core/link/ask.ts). */
  answer(more: { [M in keyof Asks]?: (params: Asks[M]['params'], workspace: string) => Promise<Asks[M]['answer'] | null> }): void
  /** What the extension left while the app wasn't running. */
  offline(message: unknown): Promise<unknown>
  announce(): Promise<unknown>
  attach(send: (message: unknown) => void, live?: boolean): { receive(message: unknown): Promise<void>; close(): void }
}
