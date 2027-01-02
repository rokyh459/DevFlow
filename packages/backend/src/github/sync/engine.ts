import { note, MovedError, samePlace } from './place'
import { type Incoming, takeIn } from './takeIn'
import { db, type BackupConfig, type SyncBase } from '@devflow/core/database/db'
import { emitChange } from '@devflow/core/events'
import { nowIso } from '@devflow/core/model/ids'
import { type GitHub } from '@devflow/core/github/client'
import { NonFastForwardError, type FileWrite, type Head } from '@devflow/core/github/types'
import { getAuth } from '@devflow/core/session'
import { IDS_PATH, adoptOldIds, idsFile } from '@devflow/core/google/ids'
import { SETTINGS } from '../../shared/settings'
import type { SyncResult } from '@devflow/core/backend'
import { accountChanged } from '../account'
import { DeletedElsewhere, stopIfDeleted } from './everywhere'
import { syncState } from './schedule'
import { commitMessage } from './message'
import { baseOf, extrasOf, localFiles, shaFrom, kindOf, inBatches, idsForNewFiles, toSend } from './localFiles'
import { clearSent, noteSent, sentBefore } from './sent'

/**
 * Two-way backup. Compares git ids of local files, the repo and what both last agreed on; takes in what changed
 * in the repo (merging field by field), then pushes everything that differs as one commit.
 */

/** Changes here are noted as they are made (schedule.ts). One whose note got lost is found within this time. */
const COMPARE_MS = 60 * 60_000
/** Nothing here to send, as far as can be told without reading everything. */
async function sameHere(config: BackupConfig) {
  if (!config.comparedAt || Date.now() - Date.parse(config.comparedAt) >= COMPARE_MS) return false
  const { waiting, failedAt } = await syncState()
  if (waiting || failedAt !== null) return false
  // Not every setting says that it changed, and they are small.
  for (const [path, file] of [[IDS_PATH, idsFile], ...Object.entries(SETTINGS).map(([p, s]) => [p, s.file] as const)] as const) {
    if ((await file() ?? '') !== ((await db.syncBase.get(path))?.content ?? '')) return false
  }
  return true
}

/** `quick`: when the repo is as it was left and no change was noted here, that is all: nothing is read or compared. */
export async function syncBackup(client: GitHub, { quick = false } = {}): Promise<SyncResult> {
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
      if (head && head.commitSha !== config.lastCommit) await stopIfDeleted(client, config, head)
      const skip = quick && !!head && head.commitSha === config.lastCommit && await sameHere(config)
      const comparedAt = skip ? config.comparedAt : nowIso()
      const { commit, ...result } = skip ? { commit: config.lastCommit, pulled: 0, pushed: 0, conflicts: 0, rejected: 0 } : await syncOnce(config, client, head)
      const done = await note(config, { ...(login ? { account: login } : {}), lastCommit: commit, comparedAt, lastSyncAt: nowIso(), ...(result.pushed ? { lastPushedAt: nowIso() } : {}), lastError: null, paused: null })
      if (!done) throw new MovedError('The backup moved to another repo meanwhile.')
      return result
    } catch (error) {
      if (error instanceof DeletedElsewhere) throw error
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
  const extras = extrasOf(bases), asThere = new Map<string, { sha: string; content: string }>()
  const shaHere = shaFrom(bases, extras)
  const localSha = new Map<string, string>()
  for (const [path, file] of local) localSha.set(path, await shaHere(path, file))

  const result = { pulled: 0, pushed: 0, conflicts: 0, rejected: 0, commit: head?.commitSha ?? null }
  const ignored = new Map([...bases].filter(([, b]) => b.ignored))
  const renamed = new Set<string>()
  const touched = new Set<string>()

  // What changed in the repo, downloaded before the database is touched: a transaction can't wait for the network.
  const incoming: Incoming[] = [], sent = await sentBefore()
  for (const path of new Set([...remote.keys(), ...bases.keys()])) {
    const kind = kindOf(path)
    const sha = remote.get(path)
    if (!kind || kind === 'generated' || sha === bases.get(path)?.sha || sha === localSha.get(path)) continue
    // Sent from here, but the answer never came: it is no change of another device.
    if (sha && sent[path]?.includes(sha)) { bases.set(path, { path, sha, content: '' }); continue }
    incoming.push({ path, kind, sha, text: '' })
  }
  await inBatches(incoming.filter(p => p.sha), 8, async p => { p.text = await client.getBlob(config, p.sha!, p.kind === 'file' || p.kind === 'soundfile') })
  const importIds = await idsForNewFiles(incoming)

  await db.transaction('rw', db.tables, async () => {
    await stay()
    await takeIn(incoming, { bases, localSha, local, importIds, ignored, extras, asThere, renamed, touched, result })
  })

  // Push whatever differs. Generated files go along with real changes, so two DevFlow versions never take turns rewriting them.
  // Nothing taken in: what was read above still stands, and an edit made since starts a backup of its own.
  const before = local
  if (incoming.length) local = await localFiles()
  const writes: FileWrite[] = []
  const shas = new Map<string, string>()
  const generated: FileWrite[] = []
  for (const [path, file] of local) {
    const there = asThere.get(path)
    const same = before.get(path)?.content === file.content && !extras.has(path)
    const sha = there?.content === file.content ? there.sha : same ? localSha.get(path)! : await shaHere(path, file)
    shas.set(path, sha)
    if (remote.get(path) === sha) continue
    const write = { path, content: toSend(path, file.content, extras), binary: file.binary }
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
    await noteSent(sent, writes, shas)
    result.commit = (await client.commit(config, branch, head, writes, commitMessage(writes, bases, projects, !head))).commitSha
    result.pushed = writes.length
  }

  await db.transaction('rw', db.syncBase, db.backup, db.kv, async () => {
    await stay()
    await clearSent()
    const rows: SyncBase[] = [...ignored.values()].filter(b => !local.has(b.path))
    for (const [path, file] of local) {
      const skipped = !writes.length && generated.some(g => g.path === path)
      rows.push(baseOf(path, skipped ? remote.get(path)! : shas.get(path)!, file, extras))
    }
    // Only what is different is written: after most backups that is a few of thousands.
    const kept = new Map((await db.syncBase.toArray()).map(b => [b.path, b]))
    const next = new Set(rows.map(r => r.path))
    await db.syncBase.bulkDelete([...kept.keys()].filter(p => !next.has(p)))
    const known = (r: SyncBase) => { const { sha, content, ignored, extra } = r; return JSON.stringify([sha, content, !!ignored, extra ?? null]) }
    await db.syncBase.bulkPut(rows.filter(r => !kept.has(r.path) || known(kept.get(r.path)!) !== known(r)))
  })
  // Views follow the database by themselves. Announcing the records too would start another backup.
  if (touched.size) emitChange(['conflicts', 'rejected'])
  return result
}
