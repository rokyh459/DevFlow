import { z } from 'zod'
import { base64ToBytes } from '../github/client'
import { db } from '../../database/db'
import { isLive } from '../model/plan'
import type { Doc } from '../model/schemas'
import { ActionError, defineAction, type ActionContext } from './registry'
import { base64Size } from './localFile'
import { beforeCreate, beforeUpdate } from './entities'
import { MAX_FILE_BYTES } from './entities'
import { nextOrder, quoted } from './entities'

/*
 * What a doc or folder listens to, put in DevFlow once the person applied it. Internal: agents get no tool for any of it.
 * What is written to the computer goes through the helper (modules/docs/sources/apply.ts).
 */

/** A longer text is kept as a file: the editor isn't made for it. */
const MAX_TEXT = 2 * 1024 * 1024
export const formatOf = (path: string, size: number): Doc['format'] => (size > MAX_TEXT ? 'file' : /\.(md|markdown)$/i.test(path) ? 'md' : /\.html?$/i.test(path) ? 'page' : 'file')
/** A doc's text as DevFlow keeps it: no mark at its start, and one kind of line end. */
export const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\r\n/g, '\n')
export const nameOf = (path: string) => path.split('/').pop()!

const item = z.object({
  path: z.string().min(1).describe('Where it is in the folder that listens, or its own file’s name'),
  docId: z.string().nullable().default(null).describe('null: a new one'),
  remove: z.boolean().optional().describe('The file was deleted: its doc goes to Trash'),
  data: z.string().optional().describe('The contents, base64'),
  mime: z.string().default('application/octet-stream'),
}).strict()

/** The folders of a path below the one that listens, made where they aren't there yet. */
async function folderFor(ctx: ActionContext, projectId: string, root: string, path: string) {
  let at = root
  for (const name of path.split('/').slice(0, -1)) {
    const there = (await db.folders.where('parentId').equals(at).toArray()).find(f => isLive(f) && f.name.toLowerCase() === name.trim().toLowerCase())
    at = there?.id ?? (await ctx.create('folder', await beforeCreate('folder', ctx, { projectId, parentId: at, name }))).id
  }
  return at
}

async function put(ctx: ActionContext, doc: Doc | null, i: z.infer<typeof item>, place: { projectId: string | null; folderId: string | null }, source: Doc['source']): Promise<Doc> {
  const data = i.data!, size = base64Size(data)
  if (size > MAX_FILE_BYTES) throw new ActionError('Files can be up to 5 MB.')
  if (doc) {
    if (doc.format !== 'file') return ctx.update('doc', doc.id, { ...await beforeUpdate('doc', ctx, doc, { body: textOf(base64ToBytes(data)) }), source })
    if ((doc.file?.store ?? 'github') !== 'github') throw new ActionError('It is kept in Google. Move it into the GitHub backup first.')
    const next = await ctx.update('doc', doc.id, { file: { ...doc.file!, size }, source })
    await ctx.put('files', doc.id, { id: doc.id, data })
    return next
  }
  const name = nameOf(i.path), format = formatOf(name, size)
  if (format !== 'file') {
    const input = await beforeCreate('doc', ctx, { ...place, title: name.replace(/\.[^.]+$/, ''), format, template: 'blank', body: textOf(base64ToBytes(data)) })
    return ctx.create('doc', { ...input, source })
  }
  const made = await ctx.create('doc', { ...place, title: name, format, file: { name, mime: i.mime, size }, source, order: await nextOrder('doc', d => d.projectId === place.projectId) })
  await ctx.put('files', made.id, { id: made.id, data })
  return made
}

/** `folder`: the one that listens. Without it, new docs go in `folderId`. */
type Into = { projectId: string | null; folderId: string | null; folder: string | null }
async function putAll(ctx: ActionContext, items: z.infer<typeof item>[], { projectId, folderId, folder }: Into) {
  const docs: Doc[] = []
  for (const i of items) {
    try {
      const doc = i.docId ? await ctx.need('doc', i.docId) : null
      if (i.remove) { if (doc) await ctx.trash('doc', doc.id, ctx.now); continue }
      if (i.data === undefined) throw new ActionError('Its contents are missing.')
      const into = doc ? null : folder ? await folderFor(ctx, projectId!, folder, i.path) : folderId
      docs.push(await put(ctx, doc, i, { projectId, folderId: into }, { folder, path: i.path }))
    } catch (e) {
      // One transaction for all of them: which one stopped it has to be said.
      if (e instanceof ActionError) throw new ActionError(`${i.path}: ${e.message}`, e.code)
      throw e
    }
  }
  return docs
}

defineAction({
  name: 'source.apply',
  title: 'Take in changes from this computer',
  description: 'Put files of this computer in the docs that listen to them.',
  internal: true,
  input: z.object({
    projectId: z.string().nullable(), folderId: z.string().nullable().default(null).describe('Where new docs go'),
    folder: z.string().nullable().default(null).describe('The folder that listens; null for a doc by itself'),
    items: z.array(item).max(500),
  }).strict(),
  async run(ctx, { projectId, folderId, folder, items }) {
    if (projectId) await ctx.need('project', projectId)
    if (folder && !projectId) throw new ActionError('Only a folder in a project can listen.')
    const docs = await putAll(ctx, items, { projectId, folderId, folder })
    return { result: { docs }, summary: `Applied${items.length === 1 ? quoted(nameOf(items[0].path)) : ` ${items.length} files`} from this computer` }
  },
})

defineAction({
  name: 'source.add',
  title: 'Add from this computer',
  description: 'Bring files and whole folders of this computer into the docs.',
  internal: true,
  input: z.object({
    projectId: z.string().nullable(), folderId: z.string().nullable().default(null).describe('Where they go'),
    files: z.array(item).max(500).default([]),
    folders: z.array(z.object({ name: z.string().trim().min(1), items: z.array(item).max(500) }).strict()).max(100).default([]),
  }).strict(),
  async run(ctx, { projectId, folderId, files, folders }) {
    if (projectId) await ctx.need('project', projectId)
    else if (folders.length) throw new ActionError('A folder needs a project to go in.')
    const docs = await putAll(ctx, files, { projectId, folderId, folder: null }), made: { folder: string; docs: Doc[] }[] = [], names = new Set<string>()
    for (const f of folders) {
      // Two of the same name, from two places.
      let name = f.name
      for (let n = 2; names.has(name.toLowerCase()); n++) name = `${f.name} ${n}`
      names.add(name.toLowerCase())
      const { id } = await ctx.create('folder', await beforeCreate('folder', ctx, { projectId, parentId: folderId, name }))
      made.push({ folder: id, docs: await putAll(ctx, f.items, { projectId, folderId: null, folder: id }) })
    }
    const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : [])
    const one = files.length ? nameOf(files[0].path) : folders[0]?.name ?? ''
    const what = files.length + folders.length === 1 ? quoted(one) : ` ${[...count(files.length, 'file'), ...count(folders.length, 'folder')].join(' and ')}`
    return { result: { docs, folders: made }, summary: `Added${what} from this computer` }
  },
})

defineAction({
  name: 'source.mark',
  title: 'Note which file a doc is',
  description: 'Remember which file of a listening folder a doc is, so that every computer pairs the same two.',
  internal: true, quiet: true,
  input: z.object({ items: z.array(z.object({ docId: z.string(), source: z.object({ folder: z.string().nullable(), path: z.string().min(1) }).nullable() }).strict()).max(1000) }).strict(),
  async run(ctx, { items }) {
    for (const { docId, source } of items) {
      const doc = await ctx.get('doc', docId)
      if (doc && isLive(doc)) await ctx.update('doc', docId, { source: source ?? null })
    }
    return { summary: 'Paired docs with their files' }
  },
})
