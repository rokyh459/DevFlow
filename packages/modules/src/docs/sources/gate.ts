import { z } from 'zod'
import { folderTree } from '@devflow/core/actions/entities/checks'
import { sizeText } from '@devflow/core/actions/localFile'
import { ActionError, execute, logActivity } from '@devflow/core/actions/registry'
import { addGateSource, type GateItem } from '@devflow/core/actions/repoActions'
import { bytesToBase64 } from '@devflow/core/b64'
import { db } from '@devflow/core/database/db'
import { emitChange } from '@devflow/core/events'
import { saving, sources, type SourceLink } from '@devflow/core/local/sources'
import { newId, nowIso } from '@devflow/core/model/ids'
import type { Doc, Folder } from '@devflow/core/model/schemas'
import { gitBlobSha } from '@devflow/core/sync/paths'
import type { Run } from './apply'
import { isFolder, mayListen, recordOf } from './check'
import { attached } from './content'
import { listen, placeFor } from './listen'

/*
 * What an agent asks the person for before it reaches their disk: a link to a file or folder, and a file saved outside of
 * those. The person is shown where the path really leads, and that is the only place it then goes.
 */

const WHERE = 'this computer'
const linkInput = z.object({ id: z.string(), path: z.string() }).strict()
/** `expect`: the version at that path when it was asked; null: none. `version`: the doc's, filled in here. */
const saveInput = z.object({ id: z.string(), path: z.string(), expect: z.string().nullable(), version: z.string().optional() }).strict()

const titleOf = (r: Doc | Folder) => (isFolder(r) ? r.name : r.title)
const homeOf = async (r: Doc | Folder) => [(r.projectId && (await db.projects.get(r.projectId))?.name) || 'No project', titleOf(r)].join(' / ')

/** A folder in or around one that listens would give each doc two files. */
async function checkAround(folder: Folder, links: SourceLink[]) {
  const linked = new Map(links.filter(l => l.kind === 'folder' && l.link !== folder.id).map(l => [l.link, l.path]))
  const refuse = async (id: string, where: string) => {
    const there = linked.has(id) ? await recordOf(id) : null
    if (there) throw new ActionError(`“${titleOf(there)}”, ${where}, already listens to ${linked.get(id)}.`, 'conflict')
  }
  for (let up = folder.parentId; up; up = (await db.folders.get(up))?.parentId ?? null) await refuse(up, 'which it is in')
  for (const id of await folderTree(folder.id)) await refuse(id, 'a folder in it')
}

async function noted(actor: string | null, action: string, summary: string, r: Doc | Folder) {
  // Without the path: Activity goes to the backup, and where things are on this computer doesn't.
  await logActivity({ id: newId(), at: nowIso(), actor, via: 'agent', action, summary, projectId: r.projectId, targets: [{ type: isFolder(r) ? 'folder' : 'doc', id: r.id }] })
  emitChange('activity')
}
const itemFor = (name: string, r: Doc | Folder, rest: Pick<GateItem, 'input' | 'title' | 'details' | 'perform'>): GateItem =>
  ({ name, always: true, projectId: r.projectId, scope: WHERE, ...rest })

async function prepareLink(raw: unknown, actor: string | null): Promise<GateItem> {
  const { id, path } = linkInput.parse(raw), record = await recordOf(id)
  if (!record) throw new ActionError('There is no such doc or folder, or it is in Trash.', 'not_found')
  if (!mayListen(record)) throw new ActionError('It is kept in Google, or is part of a doc, so it has no file of its own.')
  const links = await sources.links()
  if (isFolder(record)) await checkAround(record, links)
  const real = await placeFor(record, path), had = links.find(l => l.link === id)?.path, what = isFolder(record) ? 'folder' : 'file'
  return itemFor('local.link', record, {
    input: { id, path: real }, title: `Sync “${titleOf(record)}” with ${real}`,
    details: [
      { label: 'In DevFlow', text: await homeOf(record) }, { label: 'On this computer', text: real }, ...(had && had !== real ? [{ label: 'Instead of', text: had }] : []),
      { label: 'Allows', text: `Reading this ${what} and writing changes to it, until it is unlinked` },
    ],
    async perform() {
      const run: Run = async (name, input) => (await execute(name, input, { via: 'agent', actor })).result
      if (await listen(record, real, run) !== real) {
        await sources.unlink(id)
        throw new ActionError(`${real} leads somewhere else now. Ask again.`, 'conflict')
      }
      await noted(actor, 'local:link', `Linked “${titleOf(record)}” to a ${what} on this computer`, record)
      return { result: { id, path: real }, summary: `“${titleOf(record)}” listens to ${real}. Nothing was copied yet: file_changes says what differs, and applies it` }
    },
  })
}

async function prepareSave(raw: unknown, actor: string | null): Promise<GateItem> {
  const { id, path, expect, version } = saveInput.parse(raw), { doc, bytes, name } = await attached(id), now = await gitBlobSha(bytes)
  if (version && version !== now) throw new ActionError(`“${name}” changed in DevFlow since this was asked. Ask again.`, 'conflict')
  const { path: real } = await saving.at(path)
  return itemFor('local.save', doc, {
    input: { id, path: real, expect, version: now }, title: expect ? `Replace ${real} with “${name}”` : `Save “${name}” to ${real}`,
    details: [{ label: 'In DevFlow', text: await homeOf(doc) }, { label: 'On this computer', text: real }, { label: 'Size', text: sizeText(bytes.length) }],
    async perform() {
      await saving.save(real, bytesToBase64(bytes), expect)
      await noted(actor, 'local:save', `Saved “${name}” on this computer`, doc)
      return { result: { id, path: real }, summary: `Saved “${name}” to ${real}` }
    },
  })
}

const KINDS = new Map([['local.link', prepareLink], ['local.save', prepareSave]])
addGateSource({
  owns: name => KINDS.has(name),
  names: () => [...KINDS.keys()],
  prepare: (name, raw, _via, actor) => KINDS.get(name)!(raw, actor),
})
