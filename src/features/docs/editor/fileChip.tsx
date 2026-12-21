import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Editor, JSONContent } from '@tiptap/core'
import { Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { RotateCcw, File as FileIcon, Github, HardDrive, Images, Loader2, MoreHorizontal, Paperclip } from 'lucide-react'
import type { Doc } from '../../../core/model/schemas'
import type { FileStore } from '../../../core/google/files'
import type { DriveFile } from '../../../core/google/api'
import { pickFromPhotos } from '../../../core/google/photos'
import { webPicture } from '../../../core/media/picture'
import { MAX_FILE_BYTES } from '../../../core/actions/entities'
import { db } from '../../../database/db'
import { act } from '../../../app/hooks'
import { connectServices, useGoogle } from '../../../app/google'
import { fileSize } from '../../../app/format'
import { useUi } from '../../../app/state'
import { kindOf } from '../../google/Files'
import { pickFromDrive } from '../../google/PickDrive'
import { attachFiles, useAddPhotos } from '../Docs'
import { FileMenu, openFile, showsAs } from './fileMenu'
import { Ask, DocContext, toast, usePicker, type SourceGroup, type Working } from './media'

/**
 * A file in the text of a doc or a note, written `[name](file:<id>)`: a chip with what kind of file it is, its name, its size
 * and where it is kept. A click opens it; its menu downloads it, moves it between the GitHub backup, Google Drive and
 * Google Photos, or into another folder. Dragged, it moves in the text. From the "/" menu it starts as a card that asks
 * for the file.
 */

const idOf = (src: string) => /^file:([\w-]+)$/.exec(src)?.[1]

const STORE: Record<string, { icon: ReactNode; label: string }> = {
  drive: { icon: <HardDrive size={12} aria-hidden />, label: 'Kept in Google Drive' },
  photos: { icon: <Images size={12} aria-hidden />, label: 'Kept in Google Photos' },
}

/** How each file goes in the text: a picture or a video where the editor shows it, a chip otherwise. */
export function nodesFor(editor: Editor, made: Doc[]): JSONContent[] {
  return made.flatMap((d): JSONContent[] => {
    const as = showsAs(d, t => !!editor.schema.nodes[t])
    return as ? [{ type: as, attrs: { src: `file:${d.id}` } }] : [{ type: 'fileChip', attrs: { src: `file:${d.id}`, name: d.file?.name ?? d.title } }, { type: 'text', text: ' ' }]
  })
}

/**
 * Puts `content` where the node at `at` is. A block in place of the only thing on its line takes the whole line, so no
 * empty line is left behind it.
 */
export function replaceNode(editor: Editor, at: number, size: number, content: JSONContent[]) {
  const $at = editor.state.doc.resolve(at)
  const blocks = content.some(c => editor.schema.nodes[c.type ?? '']?.isBlock)
  const whole = blocks && $at.depth > 0 && $at.parent.isTextblock && $at.parent.childCount === 1
  const range = whole ? { from: $at.before(), to: $at.after() } : { from: at, to: at + size }
  editor.chain().insertContentAt(range, content).run()
}

/** Where a file for the chip can come from: this computer, into the GitHub backup, Google Drive or Photos, or one in Drive or Photos. */
function useFileSources({ node, editor, getPos }: Pick<ReactNodeViewProps, 'node' | 'editor' | 'getPos'>) {
  const doc = useContext(DocContext)
  const google = useGoogle()
  const place = { projectId: doc?.projectId ?? null, folderId: doc?.folderId ?? null }
  const [working, setWorking] = useState<Working | null>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const into = useRef<FileStore>('github')
  const show = (made: Doc[]) => {
    const at = getPos()
    if (at === undefined || editor.isDestroyed || !made.length) return
    replaceNode(editor, at, node.nodeSize, nodesFor(editor, made))
  }
  // A picture is shown, so it is made small enough to show; the original can still go to Google Photos.
  const shown = (f: File) => (f.type.startsWith('image/') && f.type !== 'image/svg+xml' && editor.schema.nodes.image ? webPicture(f, MAX_FILE_BYTES).catch(() => f) : Promise.resolve(f))
  const picker = usePicker('', async files => {
    setWorking({ text: files.length > 1 ? `Adding ${files.length} files…` : `Adding ${files[0].name}…` })
    try { show(await attachFiles(place, await Promise.all(files.map(shown)), into.current, undefined, undefined, undefined, { embed: true })) } catch (e) { toast((e as Error).message) } finally { setWorking(null) }
  }, true)
  const photos = useAddPhotos(place, { accept: 'image/*,video/*', onAdded: made => show([made]) })
  const on = (service: 'drive' | 'photos') => !!google?.services.includes(service)
  const uploadTo = async (store: FileStore) => {
    const had = store === 'github' || on('drive')
    if (!had && !await connectServices(['drive'])) return
    into.current = store
    // Chrome opens a file window only right after a click, and Google's window may have come in between.
    if (had || navigator.userActivation?.isActive) picker.open()
    else useUi.getState().toast({ text: 'Google Drive is ready. Choose it once more to pick the file.' })
  }
  const fromDrive = async () => {
    if (!on('drive') && !await connectServices(['drive'])) return
    pickFromDrive('file', async (f: DriveFile) => {
      setWorking({ text: `Adding ${f.name} from Google Drive…` })
      // Only the link: the file stays in Drive, where it can be a Google Doc or Sheet too.
      try { const made = await act<Doc>('doc.link', { projectId: place.projectId, fileId: f.id, name: f.name, mime: f.mimeType }, { quiet: true }); if (made) show([made]) }
      catch (e) { toast((e as Error).message) } finally { setWorking(null) }
    })
  }
  const fromPhotos = async () => {
    if (!on('photos') && !await connectServices(['photos'])) return
    const going = stop.current = new AbortController()
    try {
      const [got] = await pickFromPhotos({ forDoc: true, signal: going.signal,
        onWaiting: () => setWorking({ text: 'Pick a photo or video in the Google Photos tab, then press Done there.', stop: () => going.abort() }),
        onProgress: () => setWorking({ text: 'Adding it from Google Photos…' }) })
      if (!got) return
      show(await attachFiles(place, [await shown(got)], 'github', 'photos', undefined, undefined, { embed: true }))
    } catch (e) {
      const { name, code, message } = e as Error & { code?: string }
      if (name !== 'AbortError') useUi.getState().toast({ text: message, tone: code === 'cancelled' ? undefined : 'error' })
    } finally { setWorking(null) }
  }
  const groups: SourceGroup[] = [
    { title: 'Upload from this computer to', sources: [
      { icon: <Github size={18} />, label: 'GitHub backup', hint: `With the rest of your DevFlow, up to ${fileSize(MAX_FILE_BYTES)}`, run: () => void uploadTo('github') },
      { icon: <HardDrive size={18} />, label: 'Google Drive', hint: on('drive') ? 'In its DevFlow folder' : 'Connect it to keep it there', run: () => void uploadTo('drive') },
      { icon: <Images size={18} />, label: 'Google Photos', hint: on('photos') ? 'A photo or video, with your own' : 'Connect it to keep it there', run: () => void photos.choose() },
    ] },
    { title: 'Or pick one from', sources: [
      { icon: <HardDrive size={18} />, label: 'Google Drive', hint: on('drive') ? 'A file you have there, linked' : 'Connect it to pick one', run: () => void fromDrive() },
      { icon: <Images size={18} />, label: 'Google Photos', hint: on('photos') ? 'One of your photos or videos' : 'Connect it to pick one', run: () => void fromPhotos() },
    ] },
  ]
  return { groups, working: photos.busy ? { text: 'Adding it to Google Photos…' } : working, picker: <>{picker.el}{photos.picker}</> }
}

function ChipView({ node, editor, getPos, selected, deleteNode }: ReactNodeViewProps) {
  const src = String(node.attrs.src ?? '')
  const id = idOf(src)
  const doc = useLiveQuery(async () => (id ? (await db.docs.get(id)) ?? null : null), [id])
  const [opening, setOpening] = useState(false)
  const from = useFileSources({ node, editor, getPos })
  if (!src) return (
    <NodeViewWrapper as="span" className="ed-chip-ask">
      {from.picker}
      <Ask icon={<Paperclip size={16} />} title="Add a file" onRemove={() => deleteNode()} working={from.working} groups={from.groups} />
    </NodeViewWrapper>
  )
  const name = doc?.title ?? String(node.attrs.name || 'File')
  if (doc === null || doc?.deletedAt) return (
    <NodeViewWrapper as="span" className="ed-chip-wrap">
      <span className="ed-chip missing-file" contentEditable={false} title={doc?.deletedAt ? 'In Trash' : 'Not on this device yet, or removed'}><FileIcon size={14} className="ed-chip-icon" aria-hidden /><span className="ed-chip-name">{name}</span>
        {doc?.deletedAt && <button type="button" className="ed-chip-more ed-chip-restore" title="It is in Trash: bring it back" aria-label={`Bring ${name} back from Trash`} onMouseDown={e => e.preventDefault()} onClick={() => void act('doc.restore', { id: doc.id })}><RotateCcw size={13} /></button>}</span>
    </NodeViewWrapper>
  )
  const kind = doc?.file ? kindOf({ mimeType: doc.file.mime, name: doc.file.name }) : null
  const Icon = kind?.icon ?? FileIcon
  const store = doc?.file?.store ? STORE[doc.file.store] : undefined
  const open = async () => { if (!doc || opening) return; setOpening(true); try { await openFile(doc) } catch (e) { toast((e as Error).message) } finally { setOpening(false) } }
  return (
    <NodeViewWrapper as="span" className="ed-chip-wrap" data-drag-handle="">
      <span className="ed-chip" contentEditable={false} data-selected={selected || undefined} role="button" tabIndex={0} title={`Open ${name}`}
        // Only its own clicks and keys: its menu stands elsewhere in the page, but React still hands the menu's up to here.
        onClick={e => { if (e.currentTarget.contains(e.target as globalThis.Node) && !(e.target as Element).closest('.ed-chip-more')) void open() }}
        onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); void open() } }}>
        {opening ? <Loader2 size={14} className="ed-chip-icon spin" aria-hidden /> : <Icon size={14} className="ed-chip-icon" aria-label={kind?.label} />}
        <span className="ed-chip-name">{name}</span>
        {!!doc?.file?.size && <span className="ed-chip-meta">{fileSize(doc.file.size)}</span>}
        {store && <span className="ed-chip-meta" title={store.label} aria-label={store.label}>{store.icon}</span>}
        {doc && <FileMenu doc={doc} shown="chip" onRemove={() => deleteNode()}
          onShow={showsAs(doc, t => !!editor.schema.nodes[t]) ? () => { const at = getPos(); if (at !== undefined) replaceNode(editor, at, node.nodeSize, nodesFor(editor, [doc])) } : undefined}
          trigger={p => <button type="button" className="ed-chip-more" aria-label={`More for ${name}`} onMouseDown={e => e.preventDefault()} {...p}><MoreHorizontal size={14} /></button>} />}
      </span>
    </NodeViewWrapper>
  )
}

export const FileChip = Node.create({
  name: 'fileChip', group: 'inline', inline: true, atom: true, draggable: true, selectable: true,
  addAttributes: () => ({ src: { default: '' }, name: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-file-chip]', getAttrs: el => ({ src: (el as HTMLElement).getAttribute('data-file-chip') ?? '', name: (el as HTMLElement).textContent ?? '' }) }],
  renderHTML: ({ node }) => ['span', { 'data-file-chip': node.attrs.src }, node.attrs.name || 'File'],
  renderText: ({ node }) => node.attrs.name || 'File',
  addNodeView: () => ReactNodeViewRenderer(ChipView),
})
