import { fromErdDoc } from '../erd/block'
import Dexie, { type Table } from 'dexie'
import type {
  Activity, Day, Doc, EntityRecord, EntityType, Folder, Habit, Journal, Template, Milestone, Note, Phase, Project, Routine, Snippet, ApiRequest, Collection, Status, Task, Via,
  MoneyAccount, MoneyCategory, MoneyDebt, MoneyEntry, MoneyGoal, MoneyPlan, MoneyTemplate, Secret, Place, Deploy,
} from '../model/schemas'
import { ENTITY_META } from '../model/schemas'
import type { RepoSnapshot } from '../github/repo'

export interface Change {
  table: string
  id: string
  before: unknown | null
  after: unknown | null
}

/** One undoable write. Every local change makes one, from any source. */
export interface Run {
  id: string
  at: string
  actor: string | null
  via: Via
  action: string
  summary: string
  status: 'done' | 'undone'
  projectId: string | null
  changes: Change[]
  /** 1: a small thing done all day long (a habit checked off). Can be undone, but isn't in Activity. */
  quiet?: 1
}

export interface Conflict {
  id: string
  type: EntityType
  recordId: string
  path: string
  field: string
  local: unknown
  remote: unknown
  at: string
}

/** A backup-repo edit that wasn't applied because it didn't match the format. Its text is kept. */
export interface Rejected {
  id: string
  path: string
  reason: string
  content: string
  at: string
}

export interface SyncBase {
  path: string
  sha: string
  content: string
  /** A remote file DevFlow refused and has no valid version of; left alone until it changes. */
  ignored?: boolean
  /** Fields in it that this version of DevFlow doesn't know: written back with it. */
  extra?: Record<string, unknown>
}

/** Something changed here that a server hasn't got yet (backend/api). One row per thing, however often it changed. */
export interface Outbox {
  /** `task:<id>`. */
  key: string
  /** New with each change: what the server is told, so the same change twice counts once, and what an answer is about. */
  id: string
  /** Sent, and no answer came: the server may have it. */
  sent?: string[]
}

/** What the desktop app last had of something, in the extension (backend/github/link/records.ts). */
export interface LinkBase {
  key: string
  hash: string
  value?: unknown
}

export interface BackupConfig {
  id: 'backup'
  owner: string
  repo: string
  branch: string
  /** The GitHub account it was set up with. Missing in one from before this was kept, until a backup works. */
  account?: string | null
  lastCommit: string | null
  lastSyncAt: string | null
  /** The last time everything here was compared with what was last sent, not only asked whether anything changed. */
  comparedAt?: string | null
  /** The last time something was sent, not only looked at. */
  lastPushedAt?: string | null
  lastError: string | null
  /**
   * public: the repo is no longer private, and nothing is pushed until it is again. account: another GitHub account is
   * signed in than the one the backup belongs to, and nothing is sent or taken in until the person has said what to do.
   */
  paused: 'public' | 'account' | null
}

/** Contents of a doc with format "file", base64. */
export interface FileRow {
  id: string
  data: string
}

/** A change to a project's real repo that waits for a person. */
export interface Approval {
  id: string
  at: string
  expiresAt: string
  agent: string
  session: string | null
  projectId: string | null
  repo: string
  /** One entry per change; a batch is approved or denied as a whole. */
  items: { action: string; input: unknown; title: string; details: { label: string; text: string; code?: boolean }[] }[]
  /** True when this can't be remembered: merge, delete, commit to the default branch. */
  always: boolean
  status: 'waiting' | 'running' | 'done' | 'denied' | 'expired' | 'failed'
  result?: unknown
  error?: string
}

/**
 * One notification, on this device only, in the shared database (`shared.ts`) with those of every workspace. Each
 * workspace's settings for them are in its kv (notify:prefs) and its backup. The `notifications` table here holds
 * only what was there before workspaces, moved to the shared one once.
 */
export interface NotificationRow {
  id: string
  /** The workspaces it is for: one, or each that uses the GitHub or Google account it came from. */
  workspaceIds: string[]
  source: 'app' | 'github' | 'google'
  kind: string
  projectId: string | null
  title: string
  body: string
  /** A DevFlow page (`projects/…?task=…`), opened on click; else `url`. */
  route: string | null
  url: string | null
  at: string
  /** The same key is never sent twice. */
  dedupeKey: string
  /** What it is about, as `owner/repo#12`: one popup for the same thing from two sources. */
  ref: string | null
  /** 0 or 1: IndexedDB can't index booleans. */
  read: 0 | 1
  priority: 'high' | 'normal' | 'low'
  /** Raised as a system popup. */
  popup: boolean
  /** The popup stays until it is answered (an approval). */
  sticky?: boolean
  /** Taken off the list; kept a while so it isn't sent again. */
  hidden?: boolean
}

export interface KV {
  key: string
  value: unknown
}

export class DevFlowDB extends Dexie {
  projects!: Table<Project, string>
  phases!: Table<Phase, string>
  milestones!: Table<Milestone, string>
  tasks!: Table<Task, string>
  folders!: Table<Folder, string>
  notes!: Table<Note, string>
  docs!: Table<Doc, string>
  snippets!: Table<Snippet, string>
  requests!: Table<ApiRequest, string>
  collections!: Table<Collection, string>
  statuses!: Table<Status, string>
  routines!: Table<Routine, string>
  habits!: Table<Habit, string>
  days!: Table<Day, string>
  journals!: Table<Journal, string>
  routineTemplates!: Table<Template, string>
  moneyAccounts!: Table<MoneyAccount, string>
  moneyCategories!: Table<MoneyCategory, string>
  moneyEntries!: Table<MoneyEntry, string>
  moneyPlans!: Table<MoneyPlan, string>
  moneyTemplates!: Table<MoneyTemplate, string>
  moneyDebts!: Table<MoneyDebt, string>
  moneyGoals!: Table<MoneyGoal, string>
  secrets!: Table<Secret, string>
  places!: Table<Place, string>
  deploys!: Table<Deploy, string>
  files!: Table<FileRow, string>
  activity!: Table<Activity, string>
  runs!: Table<Run, string>
  conflicts!: Table<Conflict, string>
  rejected!: Table<Rejected, string>
  syncBase!: Table<SyncBase, string>
  backup!: Table<BackupConfig, string>
  approvals!: Table<Approval, string>
  repoCache!: Table<RepoSnapshot, string>
  kv!: Table<KV, string>
  notifications!: Table<NotificationRow, string>
  linkBase!: Table<LinkBase, string>
  outbox!: Table<Outbox, string>

  constructor(name = 'devflow-v3') {
    super(name)
    this.version(1).stores({
      projects: 'id, key, repo',
      phases: 'id, projectId',
      milestones: 'id, projectId, phaseId',
      tasks: 'id, projectId, parentId, milestoneId, status, [projectId+number]',
      notes: 'id, projectId, taskId',
      docs: 'id, projectId',
      snippets: 'id, projectId',
      files: 'id',
      activity: 'id, at, projectId',
      runs: 'id, at, via',
      conflicts: 'id, [type+recordId]',
      rejected: 'id',
      syncBase: 'path',
      backup: 'id',
      approvals: 'id, status, at',
      repoCache: 'repo',
      kv: 'key',
    })
    // The "Designed" doc format is gone; its docs go with it. Their backup files are removed on the next push.
    this.version(2).stores({}).upgrade(tx => tx.table('docs').filter((d: { format?: string }) => d.format === 'html').delete())
    this.version(3).stores({ statuses: 'id' })
    // Projects, tasks and notes from before Google get their empty list of links, as new ones are made with.
    this.version(4).stores({}).upgrade(tx => Promise.all(['projects', 'tasks', 'notes'].map(name =>
      tx.table(name).toCollection().modify((r: { google?: unknown }) => { if (!Array.isArray(r.google)) r.google = [] }))))
    this.version(5).stores({ notifications: 'id, at, read, dedupeKey, ref, kind' })
    // Notes and docs start again, in folders. Every note but a handoff goes, and every doc with its file; what was kept in
    // Google Drive or Photos stays there, only DevFlow's record of it goes. Their backup files are removed on the next push.
    this.version(6).stores({ folders: 'id, projectId, parentId', notes: 'id, projectId, taskId, folderId', docs: 'id, projectId, folderId' }).upgrade(async tx => {
      await tx.table('notes').filter((n: { kind?: string }) => n.kind !== 'handoff').delete()
      await tx.table('docs').clear()
      await tx.table('files').clear()
    })
    this.version(7).stores({ linkBase: 'key' })
    // A diagram that was a doc of its own kind becomes a doc with the diagram in it.
    this.version(8).stores({}).upgrade(tx => tx.table('docs').filter((d: { format?: string }) => d.format === 'erd').modify((d, ref) => { ref.value = fromErdDoc(d) }))
    this.version(9).stores({ routines: 'id', habits: 'id, routineId', days: 'id, date', journals: 'id, date', runs: 'id, at, via, quiet' })
    this.version(10).stores({ routineTemplates: 'id' })
    this.version(11).stores({ requests: 'id, projectId' })
    this.version(12).stores({ requests: 'id, projectId, collectionId', collections: 'id, projectId, parentId' })
    this.version(13).stores({ outbox: 'key, id' })
    this.version(14).stores({
      moneyAccounts: 'id', moneyCategories: 'id', moneyEntries: 'id, date, projectId', moneyPlans: 'id, month', moneyTemplates: 'id', moneyDebts: 'id', moneyGoals: 'id',
    })
    this.version(15).stores({ secrets: 'id, projectId, due' })
    this.version(16).stores({ places: 'id, projectId', deploys: 'id, projectId, placeId' })
  }

  entityTable(type: EntityType): Table<EntityRecord, string> {
    return this.table(ENTITY_META[type].table)
  }
}

export let db = new DevFlowDB()

/** Tests use a fresh database per case. */
export const useDatabase = (next: DevFlowDB) => { db = next }

export const getKV = async <T>(key: string, fallback: T): Promise<T> =>
  ((await db.kv.get(key))?.value as T) ?? fallback
export const setKV = (key: string, value: unknown) => db.kv.put({ key, value })
