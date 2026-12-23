import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

/*
 * DevFlow runs in Chrome and can't open files on this computer, so an upload can name a localPath and
 * the MCP server reads it here: it fills in data (base64), and name and mime when they are left out.
 * Only uploads read files, nothing else that happens to have a localPath.
 */

/** Tools whose arguments are the upload itself. */
const FILE_TOOLS = new Set(['doc_attach'])
/** Google actions (in a `_write` tool's changes) that upload. */
const FILE_ACTIONS = new Set(['drive.upload', 'photos.add'])
export const MAX_LOCAL_FILE = 50 * 1024 * 1024

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  avif: 'image/avif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', ico: 'image/x-icon',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', m4v: 'video/x-m4v', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
  pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown',
  html: 'text/html', xml: 'application/xml', yaml: 'application/yaml', yml: 'application/yaml',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
export const mimeOf = file => MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream'

export const expand = p => (p === '~' || p.startsWith('~/') ? path.join(homedir(), p.slice(1)) : p)

/** One upload's input with its localPath read; unchanged when it has none, or already has contents. */
export function readLocalFile(input) {
  if (!input || typeof input !== 'object' || typeof input.localPath !== 'string' || input.data !== undefined || input.text !== undefined) return input
  const file = path.resolve(expand(input.localPath))
  let size
  try { size = statSync(file) } catch { throw new Error(`There is no file at ${file}.`) }
  if (!size.isFile()) throw new Error(`${file} isn’t a file.`)
  if (size.size > MAX_LOCAL_FILE) throw new Error(`${file} is ${Math.round(size.size / 1024 / 1024)} MB; uploads can be up to ${MAX_LOCAL_FILE / 1024 / 1024} MB.`)
  return { ...input, localPath: file, data: readFileSync(file).toString('base64'), name: input.name ?? path.basename(file), mime: input.mime ?? mimeOf(file) }
}

/** A tools/call's params with every upload's localPath read. Throws with a message for the agent. */
export function withLocalFiles(params) {
  const args = params?.arguments
  if (!args || typeof args !== 'object') return params
  if (FILE_TOOLS.has(params.name)) return { ...params, arguments: readLocalFile(args) }
  if (!Array.isArray(args.changes)) return params
  return { ...params, arguments: { ...args, changes: args.changes.map(c => (FILE_ACTIONS.has(c?.action) ? { ...c, input: readLocalFile(c.input) } : c)) } }
}
