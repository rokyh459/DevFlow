import { z } from 'zod'
import { ActionError } from '../../actions/registry'
import { base64Size, fileFields, fileOf, sizeText } from '../../actions/localFile'
import { base64ToBytes } from '../../github/bytes'
import * as api from '../api'
import { define, text } from './define'

/* ── Drive, Docs and Sheets (DevFlow's own files, or the whole Drive where the person allowed that) ── */

/** Photos are sent in one piece; bigger ones are better added in Google Photos itself. */
export const MAX_PHOTO_BYTES = 50 * 1024 * 1024
const folderName = async (id?: string) => (!id ? 'the DevFlow folder' : id === 'root' ? 'My Drive' : `“${(await api.driveGet('drive', id)).name}”`)

define({
  name: 'drive.upload', service: 'drive', title: 'Add a file to Drive',
  description: 'Save a file in Google Drive, in DevFlow’s folder or in folderId: a file on this computer (localPath), text, or base64 data.',
  input: z.object({ ...fileFields, text: z.string().optional().describe('Contents of a text file, instead of data'), mime: z.string().optional().describe('Default: from localPath, or text/plain'), folderId: z.string().optional().describe('From drive_files; "root" is My Drive') }).strict(),
  async preview(i) {
    if (i.text !== undefined && !i.name) throw new ActionError('Pass name.')
    const name = i.text !== undefined ? i.name! : fileOf(i).name
    return {
      title: `Save “${name}” in Google Drive, in ${await folderName(i.folderId)}`,
      details: i.text !== undefined ? [{ label: 'Contents', text: i.text, code: true }] : [...text('From', i.localPath), { label: 'Size', text: sizeText(base64Size(i.data!)) }],
    }
  },
  async run(i) {
    const { name, bytes } = i.text !== undefined
      ? { name: i.name!, bytes: new TextEncoder().encode(i.text) }
      : (({ name, data }) => ({ name, bytes: base64ToBytes(data) }))(fileOf(i))
    const f = await api.driveUpload('drive', { name, mime: i.mime ?? 'text/plain', bytes, folder: i.folderId ?? await api.driveFolder() })
    return { result: { fileId: f.id, url: f.webViewLink }, summary: `Saved “${name}” in Google Drive` }
  },
})
define({
  name: 'drive.folder', service: 'drive', title: 'Make a Drive folder',
  description: 'Make a folder in Google Drive, in My Drive or in folderId.',
  input: z.object({ name: z.string().trim().min(1), folderId: z.string().default('root') }).strict(),
  preview: async i => ({ title: `Make the folder “${i.name}” in ${await folderName(i.folderId)}`, details: [] }),
  async run(i) { const f = await api.driveMakeFolder('drive', i.name, i.folderId); return { result: { folderId: f.id, url: f.webViewLink }, summary: `Made the folder “${i.name}” in Google Drive` } },
})
define({
  name: 'drive.rename', service: 'drive', title: 'Rename a Drive file', anyFile: true,
  description: 'Rename a file or folder in Google Drive (Docs and Sheets too).',
  input: z.object({ fileId: z.string(), name: z.string().trim().min(1) }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Rename “${f.name}” to “${i.name}”`, details: [] } },
  async run(i) { await api.driveUpdate('drive', i.fileId, { name: i.name }); return { result: { fileId: i.fileId }, summary: `Renamed a file to “${i.name}” in Google Drive` } },
})
define({
  name: 'drive.move', service: 'drive', title: 'Move a Drive file', anyFile: true,
  description: 'Move a file or folder into another folder. People who can see that folder can then see the file.',
  input: z.object({ fileId: z.string(), folderId: z.string().describe('From drive_files; "root" is My Drive') }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Move “${f.name}” to ${await folderName(i.folderId)}`, details: [] } },
  async run(i) { const f = await api.driveMove('drive', i.fileId, i.folderId); return { result: { fileId: i.fileId }, summary: `Moved “${f.name}” in Google Drive` } },
})
define({
  name: 'drive.star', service: 'drive', title: 'Star a Drive file', minor: true, anyFile: true,
  description: 'Put a star on a Drive file, or take it off.',
  input: z.object({ fileId: z.string(), starred: z.boolean().default(true) }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `${i.starred ? 'Star' : 'Take the star off'} “${f.name}”`, details: [] } },
  async run(i) { await api.driveUpdate('drive', i.fileId, { starred: i.starred }); return { result: { fileId: i.fileId }, summary: i.starred ? 'Starred' : 'Took the star off' } },
})
define({
  name: 'drive.write', service: 'drive', title: 'Replace a text file in Drive',
  description: 'Replace everything in a text file in Google Drive. For a Google Doc use docs.write, for a Sheet sheets.write.',
  input: z.object({ fileId: z.string(), text: z.string() }).strict(),
  async preview(i) { const f = await textFile(i.fileId); return { title: `Replace everything in “${f.name}”`, details: [{ label: 'New contents', text: i.text || '(nothing)', code: true }] } },
  async run(i) { const f = await textFile(i.fileId); await api.driveReplace('drive', i.fileId, f.mimeType, new TextEncoder().encode(i.text)); return { result: { fileId: i.fileId }, summary: `Changed “${f.name}” in Google Drive` } },
})
const textFile = async (id: string) => {
  const f = await api.driveGet('drive', id)
  if (!api.isTextFile(f)) throw new ActionError(`“${f.name}” isn’t a text file (${f.mimeType}).`)
  return f
}
define({
  name: 'drive.restore', service: 'drive', title: 'Take a Drive file out of the trash', anyFile: true,
  description: 'Bring a file back from the Drive trash.',
  input: z.object({ fileId: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Take “${f.name}” out of the Google Drive trash`, details: [] } },
  async run(i) { const f = await api.driveUpdate('drive', i.fileId, { trashed: false }); return { result: { fileId: i.fileId }, summary: `Brought “${f.name}” back from the Google Drive trash` } },
})
define({
  name: 'drive.trash', service: 'drive', title: 'Move a Drive file to the trash', anyFile: true,
  description: 'Move a file or folder (with everything in it) to the Drive trash (it can be restored there for 30 days). Always asks.',
  input: z.object({ fileId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Move “${f.name}” to the Google Drive trash`, details: f.mimeType === api.DRIVE_TYPE.folder ? [{ label: 'Folder', text: 'Everything in it goes too.' }] : [] } },
  async run(i) { await api.driveTrash('drive', i.fileId); return { result: { trashed: i.fileId }, summary: 'Moved a file to the Google Drive trash' } },
})
