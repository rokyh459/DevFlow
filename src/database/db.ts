import Dexie, { type Table } from 'dexie'
import type {
  Activity, Doc, EntityRecord, EntityType, Milestone, Note, Phase, Project, Snippet, Status, Task, Via,
} from '../core/model/schemas'
import { ENTITY_META } from '../core/model/schemas'
import type { RepoSnapshot } from '../core/github/repo'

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
}

export interface BackupConfig {
  id: 'backup'
  owner: string
  repo: string
  branch: string
  lastCommit: string | null
  lastSyncAt: string | null
  lastError: string | null
  /** Set when the repo is no longer private: nothing is pushed until it is again. */
  paused: 'public' | null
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

export interface KV {
  key: string
  value: unknown
}

export class DevFlowDB extends Dexie {
  projects!: Table<Project, string>
  phases!: Table<Phase, string>
  milestones!: Table<Milestone, string>
  tasks!: Table<Task, string>
  notes!: Table<Note, string>
  docs!: Table<Doc, string>
  snippets!: Table<Snippet, string>
  statuses!: Table<Status, string>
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
