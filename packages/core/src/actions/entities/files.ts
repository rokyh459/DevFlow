import { z } from 'zod'
import { db } from '../../database/db'
import { isLive } from '../../model/plan'
import { writtenFile } from '../../model/schemas'
import { bytesToBase64 } from '../../b64'
import { ActionError, defineAction } from '../registry'
import { base64Size, fileFields, fileOf } from '../localFile'
import { checkFolder } from './checks'
import { nextOrder, quoted } from './shared'

/** What goes to the GitHub backup. A file kept in Google Drive may be as big as media: only a copy stays on this computer. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
/** Audio and video, already compressed on this device (core/media/compress.ts), may be bigger. */
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024
defineAction({
  name: 'doc.attach',
  title: 'Attach a file',
  description: 'Add a file (image, PDF, CSV, JSON, text, audio, video) to a project’s docs, up to 5 MB (audio, video and with store "drive" up to 20 MB; compress media first). Give localPath for a file on this computer, or data (base64) with name and mime. Leave projectId out to keep it in Unsorted.',
  input: z.object({
    projectId: z.string().nullable().default(null), folderId: z.string().nullable().default(null).describe('A folder of the project to put it in'), ...fileFields, mime: z.string().default('application/octet-stream'),
    store: z.enum(['github', 'drive', 'photos']).optional().describe('Left out: kept in the GitHub backup'),
    driveId: z.string().optional().describe('With store "drive": the Google Drive file it was uploaded as (DevFlow uploads it first)'),
    photosId: z.string().optional().describe('With store "photos": the Google Photos item it was added as (DevFlow adds it first)'),
    from: z.enum(['photos']).optional().describe('"photos" when it was picked from Google Photos'),
    embed: z.boolean().optional().describe('Shown in a doc or note, not listed'),
  }).strict(),
  async run(ctx, { projectId, folderId, mime, store, driveId, photosId, from, embed, ...file }) {
    const { name, data } = fileOf(file)
    if (folderId) await checkFolder(ctx, folderId, projectId)
    if (store === 'photos' && !photosId) throw new ActionError('A file kept in Google Photos needs its photosId.')
    if (store === 'drive' && !driveId) throw new ActionError('A file kept in Google Drive needs its driveId.')
    if (projectId) await ctx.need('project', projectId)
    const size = base64Size(data)
    const media = /^(audio|video)\//.test(mime) || !!store && store !== 'github'
    if (size > (media ? MAX_MEDIA_BYTES : MAX_FILE_BYTES)) throw new ActionError(media ? 'Audio, video and files kept in Google can be up to 20 MB.' : 'Files can be up to 5 MB, or 20 MB in Google Drive.')
    const doc = await ctx.create('doc', {
      projectId, folderId, title: name, format: 'file', file: { name, mime, size, ...(store === 'drive' ? { store, driveId } : store === 'photos' ? { store, photosId } : {}), ...(embed ? { embed } : {}) }, ...(from ? { from } : {}), order: await nextOrder('doc', d => d.projectId === projectId),
    })
    await ctx.put('files', doc.id, { id: doc.id, data })
    return { result: doc, summary: `Attached${quoted(name)}` }
  },
})

defineAction({
  name: 'doc.link',
  title: 'Add a Drive file to a project',
  description: 'Show a file that is in Google Drive (a Doc, a Sheet, a PDF …) among a project’s docs, by its fileId. Only the link is kept: the file stays in Drive, and removing the doc leaves it there. Leave projectId out for Unsorted.',
  input: z.object({ projectId: z.string().nullable().default(null), fileId: z.string().min(1), name: z.string().trim().min(1), mime: z.string().min(1) }).strict(),
  async run(ctx, { projectId, fileId, name, mime }) {
    if (projectId) await ctx.need('project', projectId)
    const there = (await db.docs.toArray()).find(d => isLive(d) && d.projectId === projectId && d.file?.driveId === fileId)
    if (there) return { result: there, summary: `${quoted(name).trim()} is already there` }
    const doc = await ctx.create('doc', {
      projectId, title: name, format: 'file', file: { name, mime, size: 0, store: 'drive', driveId: fileId, linked: true }, order: await nextOrder('doc', d => d.projectId === projectId),
    })
    return { result: doc, summary: `Added${quoted(name)} from Google Drive` }
  },
})

defineAction({
  name: 'doc.replaceFile',
  title: 'Change an attached file',
  description: 'Put new contents in a file kept in the GitHub backup, such as a drawing saved again.',
  input: z.object({ id: z.string(), data: z.string().min(1), mime: z.string().optional() }).strict(),
  internal: true,
  async run(ctx, { id, data, mime }) {
    const doc = await ctx.need('doc', id)
    if (doc.format !== 'file' || !doc.file) throw new ActionError('That doc isn’t a file.')
    if ((doc.file.store ?? 'github') !== 'github') throw new ActionError('Only a file kept in the GitHub backup can be changed here.')
    const size = base64Size(data)
    if (size > MAX_FILE_BYTES) throw new ActionError('Files can be up to 5 MB.')
    const next = await ctx.update('doc', id, { file: { ...doc.file, size, ...(mime ? { mime } : {}) } })
    await ctx.put('files', id, { id, data })
    return { result: next, summary: `Changed${quoted(doc.title)}` }
  },
})

defineAction({
  name: 'doc.store',
  title: 'Move a doc or file between GitHub, Google Drive and Google Photos',
  description: 'Record where a doc or an attached file is kept. DevFlow uploads it first; this only notes the place.',
  input: z.object({
    id: z.string(), store: z.enum(['github', 'drive', 'photos']), driveId: z.string().optional(), photosId: z.string().optional(),
    body: z.string().optional().describe('For a doc written in DevFlow: the text that was uploaded, or that came back'),
  }).strict(),
  internal: true,
  async run(ctx, { id, store, driveId, photosId, body }) {
    const doc = await ctx.need('doc', id)
    if (doc.format !== 'file') {
      if (store !== 'drive') throw new ActionError('That doc is already in the GitHub backup.')
      if (!driveId) throw new ActionError('A doc kept in Google Drive needs its driveId.')
      if (body !== doc.body) throw new ActionError('The doc changed while it was being moved. Try again.', 'conflict')
      const bytes = new TextEncoder().encode(doc.body)
      const next = await ctx.update('doc', id, { format: 'file', body: '', file: { ...writtenFile(doc), size: bytes.byteLength, store, driveId, written: doc.format } })
      await ctx.put('files', id, { id, data: bytesToBase64(bytes) })
      return { result: next, summary: `Moved${quoted(doc.title)} to Google Drive` }
    }
    if (!doc.file) throw new ActionError('That doc isn’t a file.')
    if (doc.file.written && store === 'github') {
      if (body === undefined) throw new ActionError('The doc’s text from Google Drive is missing.')
      const next = await ctx.update('doc', id, { format: doc.file.written, body, file: null })
      await ctx.remove('files', id)
      return { result: next, summary: `Moved${quoted(doc.title)} back into DevFlow` }
    }
    if (doc.file.linked) throw new ActionError('That file lives in Google Drive; DevFlow only links to it.')
    if (store === 'drive' && !driveId) throw new ActionError('A file kept in Google Drive needs its driveId.')
    if (store === 'photos' && !photosId) throw new ActionError('A file kept in Google Photos needs its photosId.')
    if (store === 'github' && doc.file.size > MAX_FILE_BYTES && !/^(audio|video)\//.test(doc.file.mime) && (doc.file.store ?? 'github') !== 'github') throw new ActionError('The GitHub backup takes files up to 5 MB. This one stays where it is.')
    const { store: _s, driveId: _d, photosId: _p, ...rest } = doc.file
    const next = await ctx.update('doc', id, { file: store === 'drive' ? { ...rest, store, driveId } : store === 'photos' ? { ...rest, store, photosId } : rest, ...(store === 'photos' ? { from: 'photos' } : {}) })
    return { result: next, summary: `Moved${quoted(doc.title)} to ${store === 'drive' ? 'Google Drive' : store === 'photos' ? 'Google Photos' : 'the GitHub backup'}` }
  },
})
