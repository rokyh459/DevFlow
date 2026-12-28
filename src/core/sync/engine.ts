import { db, type BackupConfig, type SyncBase } from '../../database/db'
import { emitChange } from '../events'
import { newId, nowIso, uniqueKey } from '../model/ids'
import { activitySchema, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type Activity, type Doc, type EntityRecord, type EntityType } from '../model/schemas'
import { NonFastForwardError, type FileWrite, type GitHub, type Head } from '../github/client'
import { getAuth } from '../session'
import { nextNumber } from '../actions/entities'
import { execute } from '../actions/registry'
import { docProblems } from '../docs/validate'
import { base64Sha, deserializeRecord, filePath, gitBlobSha, parsePath, pathFor, serializeRecord } from './files'
import { generatedFiles } from './generated'
import { IDS_PATH, adoptOldIds, idsFile, takeIds } from '../google/ids'
import { PREFS_PATH, prefsFile, takePrefs } from '../notify/prefs'
import { ROUTINE_PREFS_PATH, routinePrefsFile, takeRoutinePrefs } from '../routine/prefs'
import { SHORTCUTS_PATH, shortcutsFile, takeShortcuts } from '../shortcuts/prefs'
import { SKILLS_PATH, skillsFile, takeSkills } from '../skills/prefs'
import { dropSound, SOUND_FILE, SOUND_META, soundFiles, takeSoundData, takeSoundMeta } from '../notify/sounds'
import { keepBoth } from './keepBoth'
import { mergeRecord } from './merge'
import { commitMessage } from './message'

/**
 * Two-way backup. Compares git ids of local files, the repo and what both last agreed on; takes in what changed
 * in the repo (merging field by field), then pushes everything that differs as one commit.
 */
export interface SyncResult { pulled: number; pushed: number; conflicts: number; rejected: number }

type Kind = 'record' | 'file' | 'activity' | 'ids' | 'prefs' | 'sound' | 'soundfile' | 'generated'
interface LocalFile { kind: Kind; content: string; binary?: boolean }

/** The files of settings that go with the person, each taken in one setting at a time. */
const SETTINGS: Record<string, { file(): Promise<string | null>; take(text: string, base: string | undefined): Promise<void> }> = {
  [PREFS_PATH]: { file: prefsFile, take: takePrefs },
  [ROUTINE_PREFS_PATH]: { file: routinePrefsFile, take: takeRoutinePrefs },
  [SKILLS_PATH]: { file: skillsFile, take: takeSkills },
  [SHORTCUTS_PATH]: { file: shortcutsFile, take: takeShortcuts },
}

const ACTIVITY = /^activity\/(\d{4}-\d{2})\.jsonl$/
const kindOf = (path: string): Kind | null => {
  if (ACTIVITY.test(path)) return 'activity'
  if (path === IDS_PATH) return 'ids'
  if (path in SETTINGS) return 'prefs'
  if (SOUND_META.test(path)) return 'sound'
  if (SOUND_FILE.test(path)) return 'soundfile'
  if (['devflow.json', 'AGENTS.md', 'README.md'].includes(path) || path.startsWith('schema/')) return 'generated'
  if (/^files\/[0-9A-Z]{26}\.\w+$/.test(path)) return 'file'
  return parsePath(path) ? 'record' : null // anything else isn't ours and is never touched
}
const shaOf = (f: { content: string; binary?: boolean }) => (f.binary ? base64Sha(f.content) : gitBlobSha(f.content))

async function localFiles(): Promise<Map<string, LocalFile>> {
  const files = new Map<string, LocalFile>()
  for (const type of ENTITY_TYPES) {
    for (const row of await db.entityTable(type).toArray()) files.set(pathFor(type, row), { kind: 'record', content: serializeRecord(type, row) })
  }
  const contents = new Map((await db.files.toArray()).map(f => [f.id, f.data]))
  for (const doc of await db.docs.toArray()) {
    // A file kept in Google Drive or Photos is only described in the backup; its contents stay there.
    if (doc.format === 'file' && (doc.file?.store ?? 'github') === 'github' && contents.has(doc.id)) files.set(filePath(doc), { kind: 'file', content: contents.get(doc.id)!, binary: true })
  }
  const months = new Map<string, Activity[]>()
  for (const entry of await db.activity.toArray()) {
    const month = entry.at.slice(0, 7)
    months.set(month, [...(months.get(month) ?? []), entry])
  }
  for (const [month, entries] of months) {
    entries.sort((a, b) => (a.at + a.id).localeCompare(b.at + b.id))
    files.set(`activity/${month}.jsonl`, { kind: 'activity', content: `${entries.map(e => JSON.stringify(e)).join('\n')}\n` })
  }
  const ids = await idsFile()
  if (ids) files.set(IDS_PATH, { kind: 'ids', content: ids })
  for (const [path, settings] of Object.entries(SETTINGS)) {
    const content = await settings.file()
    if (content) files.set(path, { kind: 'prefs', content })
  }
  for (const f of await soundFiles()) files.set(f.path, { kind: f.binary ? 'soundfile' : 'sound', content: f.content, binary: f.binary })
  for (const [path, content] of Object.entries(await generatedFiles())) files.set(path, { kind: 'generated', content })
  return files
}

/** The backup was pointed at another repo while one ran: what that one learnt says nothing about the new place. */
class MovedError extends Error {}
const samePlace = (a: BackupConfig, b: BackupConfig | undefined) => !!b && a.owner === b.owner && a.repo === b.repo && a.branch === b.branch
/** Note how a backup to this place went; not when the backup is somewhere else by now. */
const note = (config: BackupConfig, patch: Partial<BackupConfig>) => db.transaction('rw', db.backup, async () => {
  if (!samePlace(config, await db.backup.get('backup'))) return false
  await db.backup.update('backup', patch)
  return true
})

/**
 * Is another GitHub account signed in than the one this backup belongs to? In a backup from before the account was
 * kept, that shows once its repo can't be seen (`paused`).
 */
export const accountChanged = (config: Pick<BackupConfig, 'owner' | 'account' | 'paused'>, login: string) =>
  config.account ? config.account.toLowerCase() !== login.toLowerCase() : config.paused === 'account' && config.owner.toLowerCase() !== login.toLowerCase()

export async function syncBackup(client: GitHub): Promise<SyncResult> {
  const login = (await getAuth())?.login
  const who = login ? `@${login}` : 'your account'
  let config: BackupConfig | undefined
  let failure: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    config = await db.backup.get('backup')
    if (!config) throw new Error('The backup isn’t set up yet.')
    const { owner, repo } = config
    try {
      if (login && accountChanged(config, login)) {
        await note(config, { paused: 'account' })
        throw new Error(`This workspace backs up to ${owner}/${repo} with @${config.account ?? owner}, but ${who} is signed in. Open DevFlow to choose where it backs up.`)
      }
      // Asked together: each is a round trip, and nothing is read in or sent before the repo is known to be private.
      const [info, head] = await Promise.all([client.getRepo(config), client.getHead(config, config.branch)])
      if (!info) {
        // Set up before the account was kept, in a repo of someone else's by now: most likely another account signed in.
        if (login && !config.account && owner.toLowerCase() !== login.toLowerCase()) await note(config, { paused: 'account' })
        throw new Error(`The backup repo ${owner}/${repo} is gone, or ${who} can’t see it.`)
      }
      if (!info.private) {
        const lastError = `${config.owner}/${config.repo} is public, so backup is paused. Make it private on GitHub to continue.`
        await note(config, { paused: 'public', lastError })
        throw new Error(lastError)
      }
      if (!info.canPush) throw new Error(`${who[0] === '@' ? who : 'Your account'} can’t write to the backup repo ${owner}/${repo}.`)
      const { commit, ...result } = await syncOnce(config, client, head)
      const done = await note(config, { ...(login ? { account: login } : {}), lastCommit: commit, lastSyncAt: nowIso(), ...(result.pushed ? { lastPushedAt: nowIso() } : {}), lastError: null, paused: null })
      if (!done) throw new MovedError('The backup moved to another repo meanwhile.')
      return result
    } catch (error) {
      failure = error
      if (error instanceof MovedError) continue // again, to where it is now
      if (!(error instanceof NonFastForwardError)) break
      await new Promise(r => setTimeout(r, 200 * 2 ** attempt))
    }
  }
  await note(config!, { lastError: (failure as Error).message })
  throw failure
}

async function syncOnce(config: BackupConfig, client: GitHub, head: Head | null): Promise<SyncResult & { commit: string | null }> {
  const { branch } = config
  const bases = new Map((await db.syncBase.toArray()).map(b => [b.path, b]))
  const remote = new Map<string, string>()
  const stay = async () => { if (!samePlace(config, await db.backup.get('backup'))) throw new MovedError('The backup moved to another repo meanwhile.') }
  if (head && head.commitSha === config.lastCommit) for (const b of bases.values()) remote.set(b.path, b.sha)
  else if (head) for (const e of await client.getTree(config, head.treeSha)) remote.set(e.path, e.sha)
  // No backup there any more: the repo was deleted and made again, or emptied, or its branch is gone. That isn't
  // everything having been deleted on another computer: what was agreed no longer counts, and all of it is sent again.
  if (!head || (bases.has('devflow.json') && !remote.has('devflow.json'))) bases.clear()

  await adoptOldIds()
  let local = await localFiles()
  const localSha = new Map<string, string>()
  for (const [path, file] of local) localSha.set(path, await shaOf(file))

  const result = { pulled: 0, pushed: 0, conflicts: 0, rejected: 0, commit: head?.commitSha ?? null }
  const ignored = new Map([...bases].filter(([, b]) => b.ignored))
  const renamed = new Set<string>()
  const touched = new Set<string>()

  // What changed in the repo, downloaded before the database is touched: a transaction can't wait for the network.
  const incoming: { path: string; kind: Kind; sha?: string; text: string }[] = []
  for (const path of new Set([...remote.keys(), ...bases.keys()])) {
    const kind = kindOf(path)
    const sha = remote.get(path)
    if (!kind || kind === 'generated' || sha === bases.get(path)?.sha || sha === localSha.get(path)) continue
    incoming.push({ path, kind, sha, text: '' })
  }
  await inBatches(incoming.filter(p => p.sha), 8, async p => { p.text = await client.getBlob(config, p.sha!, p.kind === 'file' || p.kind === 'soundfile') })
  const importIds = await idsForNewFiles(incoming)

  await db.transaction('rw', db.tables, async () => {
    await stay()
    const pulled: { type: EntityType; id: string }[] = []
    for (const { path, kind, sha, text } of incoming) {
      let base = bases.get(path)
      if (kind === 'file') {
        if (!sha) continue // a deleted file goes with its doc
        const id = path.slice(6, 32), here = (await db.files.get(id))?.data
        // Compared with what was here too, not only by its id: it may have changed while files were downloading.
        const changedHere = here !== undefined && here !== text && (localSha.get(path) !== base?.sha || here !== local.get(path)?.content)
        if (changedHere && await keepBoth(id, here)) touched.add('docs')
        await db.files.put({ id, data: text })
        result.pulled++
        touched.add('files')
        continue
      }
      if (kind === 'activity') {
        // Entries never change, so both sides are simply combined.
        await db.activity.bulkPut(text.split('\n').flatMap(line => {
          try { const p = activitySchema.safeParse(JSON.parse(line)); return p.success ? [p.data] : [] } catch { return [] }
        }))
        touched.add('activity')
        continue
      }

      if (kind === 'ids') {
        if (sha) { await takeIds(text, base?.content); result.pulled++ }
        continue // deleted there: written again from what is known here
      }
      if (kind === 'prefs') {
        if (sha) { await SETTINGS[path].take(text, base?.content); result.pulled++ }
        continue
      }
      // A sound of one's own: its description and its file. Gone from the backup, it goes here too unless it changed here.
      if (kind === 'sound') {
        const id = SOUND_META.exec(path)![1]
        if (sha) { if (await takeSoundMeta(text)) { result.pulled++; touched.add('sounds') } }
        else if (base && localSha.get(path) === base.sha) { await dropSound(id); result.pulled++; touched.add('sounds') }
        continue
      }
      if (kind === 'soundfile') {
        if (sha) { await takeSoundData(SOUND_FILE.exec(path)![1], text); result.pulled++; touched.add('sounds') }
        continue
      }

      const parsed = parsePath(path)!
      const { type } = parsed
      const table = db.entityTable(type)
      const here = parsed.canonical ? await table.get(parsed.stem) : undefined
      // A doc moved to or from Google Drive on another computer comes under another extension: compare with the one it had.
      let baseExt = parsed.ext
      if (sha && !base && here && pathFor(type, here) !== path) {
        base = bases.get(pathFor(type, here))
        baseExt = parsePath(pathFor(type, here))!.ext
      }
      // Compared now, not when the backup began: an edit made while files were downloading counts.
      const unchangedHere = !!here && !!base && serializeRecord(type, here) === base.content
      if (!sha) {
        ignored.delete(path)
        if (unchangedHere) {
          await table.delete(parsed.stem)
          if (type === 'doc') await db.files.delete(parsed.stem)
          result.pulled++
          touched.add(ENTITY_META[type].table)
        }
        continue // otherwise the edit here wins and the file is written again
      }

      const reject = async (reason: string) => {
        result.rejected++
        await db.rejected.put({ id: newId(), path, reason, content: text, at: nowIso() })
        // Without a valid version here there is nothing to put back: leave the file and stop reading it.
        if (!localSha.has(path)) ignored.set(path, { path, sha, content: '', ignored: true })
      }
      let raw: Record<string, unknown>
      try { raw = deserializeRecord(text, parsed.ext) } catch (e) { await reject(`It can’t be read: ${(e as Error).message}`); continue }
      // Docs in the retired "Designed" format are left out, and go from the backup with the next push.
      if (type === 'doc' && raw.format === 'html') { if (!localSha.has(path)) ignored.set(path, { path, sha, content: '', ignored: true }); continue }

      const id = parsed.canonical ? parsed.stem : importIds.get(path)!
      const current = await table.get(id)
      const baseRecord = base?.content ? tryParse(base.content, baseExt) : null
      const now = nowIso()
      // Edited by hand: the bookkeeping fields are missing or were left as they were.
      const byHand = !raw.updatedAt || (!!baseRecord && raw.updatedAt === baseRecord.updatedAt)
      const candidate = ENTITY_SCHEMAS[type].safeParse({
        createdAt: current?.createdAt ?? now, createdBy: current?.createdBy ?? null, deletedAt: null,
        ...(type === 'doc' ? { format: parsed.ext === 'json' ? 'file' : parsed.ext === 'html' ? 'page' : parsed.ext } : {}),
        ...raw, id, ...(byHand ? { updatedAt: now, updatedBy: null, via: 'repo' } : {}),
      })
      if (!candidate.success) { await reject(candidate.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('\n')); continue }
      const next = candidate.data as EntityRecord
      if (type === 'doc' && byHand) {
        const problems = docProblems(next as Doc)
        if (problems.length) { await reject(problems.join('\n')); continue }
      }
      ignored.delete(path)
      if (!parsed.canonical) renamed.add(path)

      if (!current || unchangedHere) await table.put(next)
      else {
        const { merged, conflicts } = mergeRecord(baseRecord, current as any, next as any)
        await table.put(merged as EntityRecord)
        for (const c of conflicts) {
          await db.conflicts.where('[type+recordId]').equals([type, id]).filter(x => x.field === c.field).delete()
          await db.conflicts.put({ id: newId(), type, recordId: id, path, field: c.field, local: c.local, remote: c.remote, at: now })
          result.conflicts++
        }
      }
      result.pulled++
      touched.add(ENTITY_META[type].table)
      pulled.push({ type, id })
    }
    if (pulled.length) await settleKeys()
    const byHandCount = [...renamed].length
    if (byHandCount) {
      await db.activity.put({
        id: newId(), at: nowIso(), actor: null, via: 'repo', action: 'backup.import', projectId: null, targets: pulled.slice(0, 50),
        summary: `Took in ${byHandCount} file${byHandCount === 1 ? '' : 's'} added to the backup repo`,
      })
    }
  })

  // Push whatever differs. Generated files go along with real changes, so two DevFlow versions never take turns rewriting them.
  // Nothing taken in: what was read above still stands, and an edit made since starts a backup of its own.
  const before = local
  if (incoming.length) local = await localFiles()
  const writes: FileWrite[] = []
  const shas = new Map<string, string>()
  const generated: FileWrite[] = []
  for (const [path, file] of local) {
    const sha = before.get(path)?.content === file.content ? localSha.get(path)! : await shaOf(file)
    shas.set(path, sha)
    if (remote.get(path) === sha) continue
    const write = { path, content: file.content, binary: file.binary }
    if (file.kind === 'generated' && remote.has(path)) generated.push(write)
    else writes.push(write)
  }
  for (const [path, sha] of remote) {
    if (local.has(path)) continue
    const base = bases.get(path)
    const kind = kindOf(path)
    const removedHere = (kind === 'record' || kind === 'file' || kind === 'sound' || kind === 'soundfile') && base && !base.ignored && base.sha === sha
    if (renamed.has(path) || removedHere) writes.push({ path, content: null })
  }
  if (writes.length) {
    writes.push(...generated)
    const projects = new Map((await db.projects.toArray()).map(p => [p.id, p.name]))
    result.commit = (await client.commit(config, branch, head, writes, commitMessage(writes, bases, projects, !head))).commitSha
    result.pushed = writes.length
  }

  await db.transaction('rw', db.syncBase, db.backup, async () => {
    await stay()
    const rows: SyncBase[] = [...ignored.values()].filter(b => !local.has(b.path))
    for (const [path, file] of local) {
      const skipped = !writes.length && generated.some(g => g.path === path)
      rows.push({ path, sha: skipped ? remote.get(path)! : shas.get(path)!, content: file.kind === 'record' || file.kind === 'ids' || file.kind === 'prefs' ? file.content : '' })
    }
    await db.syncBase.clear()
    await db.syncBase.bulkPut(rows)
  })
  // Views follow the database by themselves. Announcing the records too would start another backup.
  if (touched.size) emitChange(['conflicts', 'rejected'])
  return result
}

/**
 * Two computers can give the same number or key to different things while offline. The older one keeps it;
 * the other gets the next free one and remembers its old key.
 */
export async function settleKeys() {
  const projects = (await db.projects.toArray()).sort((a, b) => a.id.localeCompare(b.id))
  const keys = new Set<string>()
  for (const p of projects) {
    if (keys.has(p.key)) {
      const key = uniqueKey(p.key, projects.map(x => x.key))
      for (const t of await db.tasks.where('projectId').equals(p.id).toArray()) {
        if (t.number) await db.tasks.update(t.id, { aliases: [...new Set([...t.aliases, `${p.key}-${t.number}`])], updatedAt: nowIso() })
      }
      p.key = key
      await db.projects.update(p.id, { key, updatedAt: nowIso() })
    }
    keys.add(p.key)
    const seen = new Set<number>()
    const tasks = (await db.tasks.where('projectId').equals(p.id).toArray()).sort((a, b) => a.id.localeCompare(b.id))
    for (const t of tasks) {
      if (t.number && !seen.has(t.number)) { seen.add(t.number); continue }
      const number = await nextNumber(p)
      seen.add(number)
      await db.tasks.update(t.id, { number, aliases: t.number ? [...t.aliases, `${p.key}-${t.number}`] : t.aliases, updatedAt: nowIso() })
    }
  }
}

/** Settle them if there is anything to settle. */
export async function settleIfNeeded() {
  const twice = (list: unknown[]) => new Set(list).size !== list.length
  const [projects, tasks] = await Promise.all([db.projects.toArray(), db.tasks.toArray()])
  if (twice(projects.map(p => p.key)) || twice(tasks.filter(t => t.number && t.projectId).map(t => `${t.projectId}/${t.number}`))) await db.transaction('rw', db.tables, settleKeys)
}

/**
 * The desktop app backed up what this side has too. Remember it as if it had been done here, so the next backup from
 * here starts from that one and nothing looks changed on both sides. Only what is the same here counts; true when
 * that is everything.
 */
export async function adoptBackup(config: Pick<BackupConfig, 'owner' | 'repo' | 'branch' | 'lastCommit' | 'lastSyncAt' | 'lastPushedAt'>, shas: Record<string, string>): Promise<boolean> {
  const mine = await db.backup.get('backup')
  if (!mine || mine.owner !== config.owner || mine.repo !== config.repo || mine.branch !== config.branch) return false
  const local = await localFiles()
  let all = true
  const rows: SyncBase[] = []
  for (const [path, sha] of Object.entries(shas)) {
    const file = local.get(path)
    if (kindOf(path) === 'generated') rows.push({ path, sha, content: '' })
    else if (file && (await shaOf(file)) === sha) rows.push({ path, sha, content: file.kind === 'record' || file.kind === 'ids' || file.kind === 'prefs' ? file.content : '' })
    else all = false
  }
  for (const [path, file] of local) if (file.kind !== 'generated' && !(path in shas)) all = false
  await db.transaction('rw', db.syncBase, db.backup, async () => {
    const gone = (await db.syncBase.toCollection().primaryKeys()).filter(p => !(p in shas) && !local.has(p))
    await db.syncBase.bulkDelete(gone)
    await db.syncBase.bulkPut(rows)
    // Without all of it the repo is looked through again, whatever its last commit is.
    await db.backup.update('backup', { lastCommit: all ? config.lastCommit : null, lastSyncAt: config.lastSyncAt, lastPushedAt: config.lastPushedAt ?? null, lastError: null, paused: null })
  })
  return all
}

/** Ids for files added under a name of their own, remembered so a retry doesn't make a second record. */
async function idsForNewFiles(incoming: { path: string; kind: Kind; sha?: string }[]) {
  const ids = new Map<string, string>()
  for (const p of incoming) {
    if (p.kind !== 'record' || !p.sha || parsePath(p.path)!.canonical) continue
    const key = `import:${p.path}:${p.sha}`
    let id = (await db.kv.get(key))?.value as string | undefined
    if (!id) await db.kv.put({ key, value: (id = newId()) })
    ids.set(p.path, id)
  }
  return ids
}

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}
const tryParse = (text: string, ext: string) => { try { return deserializeRecord(text, ext) } catch { return null } }

/** Settle a conflict by keeping this device's value or taking the other one. */
export async function resolveConflict(id: string, use: 'local' | 'remote') {
  const c = await db.conflicts.get(id)
  if (!c) return
  if (use === 'remote') await execute(`${c.type}.update`, { id: c.recordId, [c.field]: c.remote })
  await db.conflicts.delete(id)
}
