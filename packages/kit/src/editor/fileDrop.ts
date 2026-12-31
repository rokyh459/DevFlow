import type { EditorView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Doc } from '@devflow/core/model/schemas'
import { embeddedFiles } from '@devflow/core/docs/embedded'
import { webPicture } from '@devflow/core/media/picture'
import { MAX_FILE_BYTES } from '@devflow/core/actions/entities/files'
import { db } from '@devflow/core/database/db'
import { act } from '../data/hooks'
import { attachFiles } from '../files/attach'

/**
 * Files dropped or pasted into a doc or a note: attached to the project like any file, marked as part of the text so the
 * docs list doesn't show them by themselves, and shown where they were put. Pictures as pictures, videos as videos (where
 * the editor has them), anything else as a file chip.
 */

export interface FilePlace { projectId: string | null; folderId: string | null }

const isPicture = (f: File) => /^image\//.test(f.type)
const isVideo = (f: File) => /^video\//.test(f.type)

/** A file chip for each of them, with a space after it to go on writing. */
export function chipNodes(view: EditorView, docs: Doc[]): PMNode[] {
  const { schema } = view.state
  return docs.flatMap(d => [schema.nodes.fileChip.create({ src: `file:${d.id}`, name: d.file?.name ?? d.title }), schema.text(' ')])
}

/** Attach the files and put them in the text at `at`. */
export async function insertFiles(view: EditorView, place: FilePlace, files: File[], at: number, opts: { videos: boolean }) {
  const pictures = files.filter(isPicture)
  const videos = opts.videos ? files.filter(isVideo) : []
  const others = files.filter(f => !pictures.includes(f) && !videos.includes(f))
  // Pictures are made small enough to keep with the text; a video is compressed and kept in the GitHub backup.
  const shown = await attachFiles(place, await Promise.all(pictures.map(f => (f.type === 'image/svg+xml' ? f : webPicture(f, MAX_FILE_BYTES).catch(() => f)))), 'github', undefined, undefined, undefined, { embed: true })
  const clips = videos.length ? await attachFiles(place, videos, 'github', undefined, undefined, undefined, { embed: true }) : []
  const kept = others.length ? await attachFiles(place, others, undefined, undefined, undefined, undefined, { embed: true }) : []
  if (view.isDestroyed || (!shown.length && !clips.length && !kept.length)) return
  const { schema } = view.state
  let tr = view.state.tr
  const pos = Math.min(at, tr.doc.content.size)
  if (kept.length) tr = tr.insert(pos, chipNodes(view, kept))
  const blocks = [...shown.map(d => schema.nodes.image.create({ src: `file:${d.id}`, alt: '' })), ...clips.map(d => schema.nodes.video.create({ src: `file:${d.id}` }))]
  if (blocks.length) tr = tr.insert(Math.min(tr.mapping.map(pos), tr.doc.content.size), blocks)
  view.dispatch(tr)
}

/** The editor's drop and paste handlers for files. `place` is read when the files come, so it can change meanwhile. */
export function fileHandlers(place: () => FilePlace, opts: { videos: boolean }) {
  return {
    handleDrop: (view: EditorView, event: DragEvent, _slice: unknown, moved: boolean) => {
      const files = [...(event.dataTransfer?.files ?? [])]
      if (moved || !files.length) return false
      event.preventDefault()
      const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to
      void insertFiles(view, place(), files, at, opts)
      return true
    },
    handlePaste: (view: EditorView, event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])]
      if (!files.length) return false
      void insertFiles(view, place(), files, view.state.selection.to, opts)
      return true
    },
  }
}

/**
 * Files put in from inside a doc, note or task that no text shows any more go to Trash (undo can bring them back). Only
 * those: a file attached in the docs list stays, shown somewhere or not. It waits a moment for the last save to land.
 */
export function trashUnused(ids: Iterable<string>, wait = 1500) {
  const list = [...ids]
  if (!list.length) return
  setTimeout(async () => {
    const docs = await db.docs.filter(d => !d.deletedAt).toArray()
    const used = await filesInUse(docs)
    for (const id of list) {
      const d = docs.find(x => x.id === id)
      if (d?.file?.embed && !used.has(id)) await act('doc.delete', { id }, { quiet: true })
    }
  }, wait)
}

/** Every file some text shows: a doc, a note, or a task's description. `docs`: the docs, when they are read already. */
export async function filesInUse(docs?: Doc[]): Promise<Set<string>> {
  const [d, notes, tasks] = await Promise.all([docs ?? db.docs.filter(x => !x.deletedAt).toArray(), db.notes.filter(n => !n.deletedAt).toArray(), db.tasks.filter(t => !t.deletedAt).toArray()])
  return embeddedFiles([...d, ...notes, ...tasks.map(t => ({ body: t.description }))])
}

/** The files a text shows, to remember while it is written. */
export const filesIn = (markdown: string) => embeddedFiles([{ body: markdown }])

/** Adds the files the editor's document shows (pictures, videos, chips) to `into`. */
export function noteFiles(doc: PMNode, into: Set<string>) {
  doc.descendants(n => {
    const src = n.attrs?.src
    if (typeof src === 'string' && src.startsWith('file:')) into.add(src.slice(5))
    return !n.isAtom
  })
}
