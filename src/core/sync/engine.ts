import { isValid as isUlid } from 'ulid'
import { db, type Rejected, type SyncBase, type SyncConfig } from '../../database/db'
import { emitChange, withoutSyncTrigger } from '../events'
import { newId, nowIso } from '../model/ids'
import {
  activitySchema, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, memberSchema, ROLES, workspaceSchema,
  type Activity, type EntityRecord, type EntityType,
} from '../model/schemas'
import { NonFastForwardError, type FileWrite, type GitHubClient, type Head, type RepoRef } from '../github/client'
import { deserializeRecord, FORMAT_VERSION, gitBlobSha, parsePath, pathFor, serializeRecord } from './files'
import { mergeRecord } from './merge'
import { generatedFiles } from './repoDocs'

export interface SyncResult {
  pulled: number
  pushed: number
  conflicts: number
  rejected: number
  commit: string | null
}

type LocalFile =
  | { kind: 'entity'; type: EntityType; id: string; content: string }
  | { kind: 'workspace' | 'members' | 'generated'; content: string }
  | { kind: 'activity'; month: string; content: string }

const META_PATH = 'devflow.json'
const MEMBERS_PATH = 'members.json'
const MAX_AUTHOR_LOOKUPS = 20

const stripWs = <T extends { workspaceId?: string }>({ workspaceId: _ws, ...rest }: T) => rest

async function buildLocalFiles(workspaceId: string): Promise<Map<string, LocalFile>> {
  const files = new Map<string, LocalFile>()
  const workspace = await db.workspaces.get(workspaceId)
  if (!workspace) throw new Error('Workspace not found')

  for (const type of ENTITY_TYPES) {
    const rows = await db.table<EntityRecord>(ENTITY_META[type].table).where('workspaceId').equals(workspaceId).toArray()
    for (const row of rows) files.set(pathFor(type, row.id), { kind: 'entity', type, id: row.id, content: serializeRecord(type, row) })
  }
  files.set(META_PATH, {
    kind: 'workspace',
    content: `${JSON.stringify({ format: FORMAT_VERSION, workspace: { name: workspace.name, key: workspace.key, description: workspace.description } }, null, 2)}\n`,
  })
  const members = (await db.members.where('workspaceId').equals(workspaceId).toArray())
    .map(stripWs).sort((a, b) => a.login.localeCompare(b.login))
  files.set(MEMBERS_PATH, { kind: 'members', content: `${JSON.stringify(members, null, 2)}\n` })

  const activity = await db.activity.where('workspaceId').equals(workspaceId).toArray()
  const byMonth = new Map<string, Activity[]>()
  for (const entry of activity) {
    const month = entry.at.slice(0, 7)
    byMonth.set(month, [...(byMonth.get(month) ?? []), entry])
  }
  for (const [month, entries] of byMonth) {
    entries.sort((a, b) => (a.at + a.id).localeCompare(b.at + b.id))
    files.set(`activity/${month}.jsonl`, { kind: 'activity', month, content: entries.map(e => JSON.stringify(stripWs(e))).join('\n') + '\n' })
  }
  for (const [path, content] of Object.entries(generatedFiles(workspace))) files.set(path, { kind: 'generated', content })
  return files
}

const kindOf = (path: string) => {
  if (path === META_PATH) return 'workspace'
  if (path === MEMBERS_PATH) return 'members'
  if (/^activity\/\d{4}-\d{2}\.jsonl$/.test(path)) return 'activity'
  if (path === 'AGENTS.md' || path.startsWith('schema/')) return 'generated'
  if (parsePath(path)) return 'entity'
  return null // README, workflows, anything else: not ours, never touched
}

export async function syncWorkspace(workspaceId: string, client: GitHubClient): Promise<SyncResult> {
  const config = await db.syncConfig.get(workspaceId)
  if (!config) throw new Error('This workspace is not connected to a GitHub repo')
  let lastError: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const result = await syncOnce(config, client)
      await db.syncConfig.update(workspaceId, { lastCommit: result.commit, lastSyncAt: nowIso(), lastError: null })
      emitChange(workspaceId, 'syncConfig')
      return result
    } catch (error) {
      lastError = error
      if (!(error instanceof NonFastForwardError)) break
      await new Promise(r => setTimeout(r, 300 * 2 ** attempt))
    }
  }
  await db.syncConfig.update(workspaceId, { lastError: (lastError as Error).message, lastSyncAt: nowIso() })
  emitChange(workspaceId, 'syncConfig')
  throw lastError
}

async function syncOnce(config: SyncConfig, client: GitHubClient): Promise<SyncResult> {
  const { workspaceId, branch } = config
  const ref: RepoRef = { owner: config.owner, repo: config.repo }
  const head: Head | null = await client.getHead(ref, branch)

  const bases = new Map((await db.syncBase.where('workspaceId').equals(workspaceId).toArray()).map(b => [b.path, b]))
  const remote = new Map<string, string>()
  if (head && head.commitSha === config.lastCommit) {
    for (const b of bases.values()) remote.set(b.path, b.sha) // nothing moved remotely since our last sync
  } else if (head) {
    for (const e of await client.getTree(ref, head.treeSha)) remote.set(e.path, e.sha)
  }

  let local = await buildLocalFiles(workspaceId)
  const localSha = new Map<string, string>()
  for (const [path, file] of local) localSha.set(path, await gitBlobSha(file.content))

  const result: SyncResult = { pulled: 0, pushed: 0, conflicts: 0, rejected: 0, commit: head?.commitSha ?? null }
  const nextBases = new Map<string, SyncBase>(bases)
  const deleteRemote = new Set<string>()
  const pulledTargets: { type: string; id: string }[] = []

  // Pass 1a: work out which remote files changed, and fetch them before touching the database
  // (an IndexedDB transaction closes if it awaits the network).
  type Pending = { path: string; kind: NonNullable<ReturnType<typeof kindOf>>; rSha: string | undefined; text?: string; author?: string | null }
  const pending: Pending[] = []
  const candidates: [string, string | undefined][] = [...remote, ...[...bases.keys()].filter(p => !remote.has(p)).map(p => [p, undefined] as [string, undefined])]
  for (const [path, rSha] of candidates) {
    const kind = kindOf(path)
    const base = bases.get(path)
    if (!kind || kind === 'generated') continue
    if (rSha === base?.sha || rSha === localSha.get(path)) continue // remote unchanged, or already identical
    pending.push({ path, kind, rSha })
  }
  await inBatches(pending.filter(p => p.rSha), 6, async p => { p.text = await client.getBlob(ref, p.rSha!) })
  // Who changed what since our last sync: one compare plus one request per new commit.
  let authors = new Map<string, string | null>()
  if (head && config.lastCommit && head.commitSha !== config.lastCommit && pending.length) {
    authors = await client.authorsSince(ref, config.lastCommit, head.commitSha).catch(() => new Map())
  }
  let authorLookups = 0
  for (const p of pending) {
    if (authors.has(p.path)) { p.author = authors.get(p.path) ?? null; continue }
    if (p.kind !== 'entity' || !p.text || !head || authorLookups >= MAX_AUTHOR_LOOKUPS) continue
    const raw = safeDeserialize(parsePath(p.path)!.type, p.text)
    const base = bases.get(p.path)
    const baseRecord = base?.content ? safeDeserialize(parsePath(p.path)!.type, base.content) : null
    if (raw && isHandEdited(raw, baseRecord)) {
      authorLookups++
      p.author = await client.lastAuthor(ref, branch, p.path).catch(() => null)
    }
  }
  // Roles apply once a workspace has members. An author we can't identify is let through: GitHub write
  // access is the hard boundary, and the change is still visible in Activity.
  const members = await db.members.where('workspaceId').equals(workspaceId).toArray()
  const mayChange = (author: string | null | undefined, kind: string) => {
    if (!members.length || !author) return true
    const role = members.find(m => m.login === author)?.role ?? 'viewer'
    const need = kind === 'members' || kind === 'workspace' ? 'admin' : 'member'
    return ROLES.indexOf(role) >= ROLES.indexOf(need)
  }
  const importIds = await stableImportIds(workspaceId, pending)

  // Pass 1b: apply them (merging where both sides changed).
  await withoutSyncTrigger(() => db.transaction('rw', db.tables, async () => {
    for (const { path, kind, rSha, text = '', author = null } of pending) {
      const base = bases.get(path)
      const lSha = localSha.get(path)

      // Remote deleted the file.
      if (rSha === undefined) {
        const parsed = parsePath(path)
        if (kind === 'entity' && parsed && !mayChange(author, kind)) {
          result.rejected++
          await db.rejected.put({
            id: newId(), workspaceId, path, kind: 'permission', author, at: nowIso(), commit: head?.commitSha ?? '',
            reason: `@${author} deleted this file but is not allowed to change records here. It was restored.`,
          })
          continue // pass 2 puts the file back
        }
        if (kind === 'entity' && parsed && lSha === base?.sha) {
          await db.table(ENTITY_META[parsed.type].table).delete(parsed.stem)
          nextBases.delete(path)
          result.pulled++
        }
        continue // otherwise local edits win and pass 2 re-creates the file
      }

      const reject = async (reason: string, extra: Partial<Rejected> = {}) => {
        result.rejected++
        await db.rejected.put({
          id: newId(), workspaceId, path, kind: 'invalid', author, at: nowIso(), commit: head?.commitSha ?? '',
          reason: `${reason}\n\n--- rejected content ---\n${text}`, ...extra,
        })
        // Without a valid local version there is nothing to restore: leave the file and stop re-reading it.
        if (!lSha) nextBases.set(path, { workspaceId, path, sha: rSha, content: '', ignored: true })
      }

      const denied = (what: string) =>
        `@${author} is a ${members.find(m => m.login === author)?.role ?? 'non-member'} here and can’t change ${what}. The change was not applied.`

      if (kind === 'workspace') {
        if (!mayChange(author, kind)) { await reject(denied('workspace settings'), { kind: 'permission' }); continue }
        try {
          const data = JSON.parse(text)?.workspace ?? {}
          const current = (await db.workspaces.get(workspaceId))!
          const next = workspaceSchema.safeParse({ ...current, ...pickDefined(data, ['name', 'key', 'description']), updatedAt: nowIso() })
          if (!next.success) { await reject(next.error.message); continue }
          if (lSha === base?.sha || !base) await db.workspaces.put(next.data)
        } catch (e) { await reject(`Invalid JSON: ${(e as Error).message}`) }
        continue
      }

      if (kind === 'members') {
        try {
          const list = memberSchema.array().parse(JSON.parse(text))
          if (!mayChange(author, kind)) {
            await reject(denied('the team'), { kind: 'permission', entityType: 'members', record: list })
            continue
          }
          const baseList: { login: string; role: string }[] = base?.content ? JSON.parse(base.content) : []
          const localList = await db.members.where('workspaceId').equals(workspaceId).toArray()
          const merged = new Map(localList.map(m => [m.login, m]))
          for (const m of list) {
            const b = baseList.find(x => x.login === m.login)
            const l = merged.get(m.login)
            if (!l || !b || l.role === b.role) merged.set(m.login, { ...m, workspaceId }) // remote wins unless only local changed it
          }
          for (const b of baseList) if (!list.some(m => m.login === b.login)) {
            const l = merged.get(b.login)
            if (l && l.role === b.role) merged.delete(b.login) // removed remotely, untouched locally
          }
          await db.members.where('workspaceId').equals(workspaceId).delete()
          await db.members.bulkPut([...merged.values()])
          result.pulled++
        } catch (e) { await reject(`Invalid members.json: ${(e as Error).message}`) }
        continue
      }

      if (kind === 'activity') {
        const entries = text.split('\n').filter(Boolean).flatMap(line => {
          try {
            const parsed = activitySchema.safeParse({ ...JSON.parse(line), workspaceId })
            return parsed.success ? [parsed.data] : []
          } catch { return [] }
        })
        await db.activity.bulkPut(entries) // union: ids are unique, entries never change
        continue
      }

      // A record file.
      const parsed = parsePath(path)!
      const { type } = parsed
      let raw: Record<string, unknown>
      try { raw = deserializeRecord(type, text) } catch (e) { await reject(`Could not parse: ${(e as Error).message}`); continue }

      const id = parsed.canonical ? parsed.stem : importIds.get(path)!
      const table = db.table<EntityRecord>(ENTITY_META[type].table)
      const current = await table.get(id)
      const baseRecord = base?.content ? safeDeserialize(type, base.content) : null
      const now = nowIso()
      const handEdited = isHandEdited(raw, baseRecord)
      const candidate = ENTITY_SCHEMAS[type].safeParse({
        createdAt: current?.createdAt ?? now,
        createdBy: current?.createdBy ?? author,
        deletedAt: null,
        ...raw,
        id,
        workspaceId,
        ...(handEdited ? { updatedAt: now, updatedBy: author, via: 'repo' } : {}),
      })
      if (!candidate.success) {
        await reject(candidate.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('\n'))
        continue
      }
      const incoming = candidate.data as EntityRecord
      if (!mayChange(author, kind)) {
        await reject(denied('records'), { kind: 'permission', entityType: type, record: incoming })
        continue
      }

      if (!parsed.canonical) deleteRemote.add(path) // renamed to <id>.<ext> in pass 2

      if (!current || lSha === base?.sha) {
        await table.put(incoming)
      } else {
        const { merged, conflicts } = mergeRecord(baseRecord, current as any, incoming as any)
        await table.put({ ...merged, workspaceId } as EntityRecord)
        for (const c of conflicts) {
          await db.conflicts.where('[type+recordId]').equals([type, id]).filter(x => x.field === c.field).delete()
          await db.conflicts.put({ id: newId(), workspaceId, type, recordId: id, path, field: c.field, local: c.local, remote: c.remote, at: now })
          result.conflicts++
        }
      }
      result.pulled++
      pulledTargets.push({ type: ENTITY_META[type].table, id })
    }

    if (pulledTargets.length) {
      await db.activity.put({
        id: newId(), workspaceId, at: nowIso(), actor: null, via: 'repo', action: 'sync.pull',
        summary: `Pulled ${pulledTargets.length} change${pulledTargets.length === 1 ? '' : 's'} from ${config.owner}/${config.repo}`,
        targets: pulledTargets.slice(0, 50),
      })
    }
  }))

  // Pass 2: push everything that differs from the remote.
  local = await buildLocalFiles(workspaceId)
  const writes: FileWrite[] = []
  const finalShas = new Map<string, string>()
  for (const [path, file] of local) {
    const sha = await gitBlobSha(file.content)
    finalShas.set(path, sha)
    if (remote.get(path) !== sha) writes.push({ path, content: file.content })
  }
  for (const [path, rSha] of remote) {
    if (local.has(path)) continue
    const base = bases.get(path)
    const kind = kindOf(path)
    const removedLocally = kind === 'entity' && base && !base.ignored && base.sha === rSha
    if (deleteRemote.has(path) || removedLocally) writes.push({ path, content: null })
  }

  let newHead = head
  if (writes.length) {
    newHead = await client.commit(ref, branch, head, writes, commitMessage(writes))
    result.pushed = writes.length
    result.commit = newHead.commitSha
  }

  // Record what both sides now agree on.
  await withoutSyncTrigger(() => db.transaction('rw', db.syncBase, async () => {
    await db.syncBase.where('workspaceId').equals(workspaceId).delete()
    const rows: SyncBase[] = []
    for (const [path, file] of local) {
      rows.push({ workspaceId, path, sha: finalShas.get(path)!, content: file.kind === 'entity' || file.kind === 'members' ? file.content : '' })
    }
    for (const b of nextBases.values()) if (b.ignored && !local.has(b.path)) rows.push(b)
    await db.syncBase.bulkPut(rows)
  }))

  if (result.pulled || result.conflicts || result.rejected) emitChange(workspaceId, [...ENTITY_TYPES.map(t => ENTITY_META[t].table), 'conflicts', 'rejected', 'members', 'workspaces'])
  return result
}

const pickDefined = (obj: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter(k => obj[k] !== undefined).map(k => [k, obj[k]]))

/** A file edited by hand (or by an agent) usually keeps the old updatedAt, or has none. */
const isHandEdited = (raw: Record<string, unknown>, base: Record<string, unknown> | null) =>
  !raw.updatedAt || (!!base && raw.updatedAt === base.updatedAt)

/**
 * Files an agent added under its own name (tasks/fix-login.json) get a ULID. The choice is remembered per
 * path and content, so a retried sync imports the same record instead of a duplicate.
 */
async function stableImportIds(workspaceId: string, pending: { path: string; rSha?: string; text?: string }[]) {
  const ids = new Map<string, string>()
  for (const p of pending) {
    const parsed = parsePath(p.path)
    if (!parsed || parsed.canonical || !p.rSha) continue
    const key = `import:${workspaceId}:${p.path}:${p.rSha}`
    let id = (await db.kv.get(key))?.value as string | undefined
    if (!id) {
      const raw = p.text ? safeDeserialize(parsed.type, p.text) : null
      id = typeof raw?.id === 'string' && isUlid(raw.id) ? raw.id : newId()
      await db.kv.put({ key, value: id })
    }
    ids.set(p.path, id)
  }
  return ids
}

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

function safeDeserialize(type: EntityType, text: string): Record<string, unknown> | null {
  try { return deserializeRecord(type, text) } catch { return null }
}

function commitMessage(writes: FileWrite[]) {
  const counts = new Map<string, number>()
  for (const w of writes) {
    const folder = w.path.includes('/') ? w.path.split('/')[0] : w.path
    if (folder === 'schema' || folder === 'AGENTS.md' || folder === 'activity') continue
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  const parts = [...counts].map(([folder, n]) => `${n} ${folder}`)
  return `DevFlow sync: ${parts.join(', ') || 'metadata'}`
}
