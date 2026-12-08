import Dexie, { type Table } from 'dexie'
import type {
  Activity, Bug, Comment, EntityRecord, EntityType, Member, Milestone, Note, Project, Repository, Snippet, Task,
  TimeEntry, Via, Workspace,
} from '../core/model/schemas'
import { ENTITY_META } from '../core/model/schemas'

export interface Change {
  table: string
  /** String form of the key, for display and lookup. */
  id: string
  /** The real primary key (a string, or an array for compound keys). */
  key?: unknown
  before: unknown | null
  after: unknown | null
}

export interface AgentRun {
  id: string
  workspaceId: string
  at: string
  actor: string | null
  action: string
  input: unknown
  status: 'done' | 'pending' | 'rejected' | 'undone' | 'failed'
  error?: string
  changes: Change[]
  summary: string
}

export interface Conflict {
  id: string
  workspaceId: string
  type: EntityType
  recordId: string
  path: string
  field: string
  local: unknown
  remote: unknown
  at: string
}

export interface Rejected {
  id: string
  workspaceId: string
  path: string
  reason: string
  at: string
  commit: string
  /** Why: the file didn't match the schema, or its author's role doesn't allow the change. */
  kind?: 'invalid' | 'permission'
  /** Who made the refused change, when known. */
  author?: string | null
  /** For permission refusals: the valid change, so an admin can accept it anyway. */
  entityType?: EntityType | 'members'
  record?: unknown
}

export interface AppNotification {
  id: string
  workspaceId: string
  kind: 'assigned' | 'mentioned' | 'focus' | 'review'
  title: string
  body: string
  actor: string | null
  targetType: 'task' | 'bug' | 'comment' | 'sync' | 'time' | null
  targetId: string | null
  at: string
  readAt: string | null
}

export interface SyncBase {
  workspaceId: string
  path: string
  sha: string
  content: string
  /** A remote file DevFlow rejected and has no valid version of; left alone until it changes. */
  ignored?: boolean
}

export interface SyncConfig {
  workspaceId: string
  owner: string
  repo: string
  branch: string
  lastCommit: string | null
  lastSyncAt: string | null
  lastError: string | null
  intervalMinutes: number
  enabled: boolean
}

export interface KV {
  key: string
  value: unknown
}

export class DevFlowDB extends Dexie {
  workspaces!: Table<Workspace, string>
  projects!: Table<Project, string>
  tasks!: Table<Task, string>
  milestones!: Table<Milestone, string>
  bugs!: Table<Bug, string>
  notes!: Table<Note, string>
  snippets!: Table<Snippet, string>
  repositories!: Table<Repository, string>
  timeEntries!: Table<TimeEntry, string>
  comments!: Table<Comment, string>
  members!: Table<Member & { workspaceId: string }, [string, string]>
  activity!: Table<Activity, string>
  agentRuns!: Table<AgentRun, string>
  conflicts!: Table<Conflict, string>
  rejected!: Table<Rejected, string>
  syncBase!: Table<SyncBase, [string, string]>
  syncConfig!: Table<SyncConfig, string>
  kv!: Table<KV, string>
  notifications!: Table<AppNotification, string>

  constructor(name = 'devflow-v2') {
    super(name)
    this.version(1).stores({
      workspaces: 'id, name',
      projects: 'id, workspaceId, status, updatedAt',
      tasks: 'id, workspaceId, projectId, parentId, milestoneId, status, dueDate, updatedAt, *assignees',
      milestones: 'id, workspaceId, projectId, dueDate',
      bugs: 'id, workspaceId, projectId, status, *assignees',
      notes: 'id, workspaceId, projectId, kind, updatedAt',
      snippets: 'id, workspaceId, projectId, language',
      repositories: 'id, workspaceId, projectId, fullName',
      timeEntries: 'id, workspaceId, taskId, projectId, startAt, endAt',
      comments: 'id, workspaceId, [targetType+targetId]',
      members: '[workspaceId+login], workspaceId',
      activity: 'id, workspaceId, at',
      agentRuns: 'id, workspaceId, at, status',
      conflicts: 'id, workspaceId, [type+recordId]',
      rejected: 'id, workspaceId',
      syncBase: '[workspaceId+path], workspaceId',
      syncConfig: 'workspaceId',
      kv: 'key',
    })
    this.version(2).stores({ notifications: 'id, workspaceId, at, readAt' })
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

export type { Via }
