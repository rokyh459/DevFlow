import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import type { ReactNodeViewProps } from '@tiptap/react'
import { Github, HardDrive, Images, Link2, Loader2, X } from 'lucide-react'
import type { Doc } from '@devflow/core/model/schemas'
import type { FileStore } from '@devflow/core/google/fileStore'
import { driveDownload, type DriveFile } from '@devflow/core/google/api'
import { pickFromPhotos } from '@devflow/core/google/photos'
import { webPicture } from '@devflow/core/media/picture'
import { MAX_FILE_BYTES } from '@devflow/core/actions/entities/files'
import { connectServices, useFileStore, useGoogle } from '../../google/google'
import { useUi } from '../../data/state'
import { fileSize } from '../../data/format'
import { attachFiles, useAddPhotos } from '../../files/attach'
import { pickFromDrive } from '../../files/PickDrive'
import { serviceOn } from '@devflow/core/google/auth'
import { DocContext, toast } from './context'

/** A place the block's picture or video can come from. */
export interface Source { icon: ReactNode; label: string; hint: string; run: () => void; /** The part of Google it is in: offered only while that is on. */ of?: 'drive' | 'photos' }
export interface SourceGroup { title: string; sources: Source[] }
/** Without the places that are turned off, and without a group that has none left. */
export const sourcesOn = (groups: SourceGroup[]) => groups.map(g => ({ ...g, sources: g.sources.filter(x => !x.of || serviceOn(x.of)) })).filter(g => g.sources.length)
/** What is going on instead of the choice, and how to stop it when it can be. */
export interface Working { text: string; stop?: () => void }

/** Asks for what the block shows: the places it can come from side by side, in groups, then a link. While it is coming, only that. */
export function Ask({ icon, title, groups, working, link, onLink, linkHint, onRemove }: {
  icon: ReactNode; title: string; groups?: SourceGroup[]; working?: Working | null
  /** Without it, there is no link to paste. */ link?: string; onLink?: (url: string) => void; linkHint?: string; onRemove: () => void
}) {
  const [text, setText] = useState('')
  return (
    <div className="ed-ask" contentEditable={false}>
      <div className="ed-ask-head">
        <p className="ed-ask-title">{icon}{title}</p>
        {!working && <button type="button" className="ed-ask-x" aria-label="Remove this block" title="Remove this block" onClick={onRemove}><X size={16} /></button>}
      </div>
      {working ? (
        <div className="ed-ask-working" role="status"><Loader2 size={16} className="spin" aria-hidden /><span>{working.text}</span>
          {working.stop && <button type="button" className="ed-ask-btn" onClick={working.stop}>Stop</button>}</div>
      ) : <>
        {groups?.map(g => (
          <div key={g.title} className="ed-ask-group" role="group" aria-label={g.title}>
            <p className="ed-ask-label" aria-hidden>{g.title}</p>
            <div className="ed-ask-sources" style={{ ['--n' as string]: g.sources.length }}>{g.sources.map(s => (
              <button key={s.label} type="button" className="ed-ask-source" onClick={s.run}>
                <span className="ed-ask-icon" aria-hidden>{s.icon}</span>
                <span className="ed-ask-text"><strong>{s.label}</strong><span>{s.hint}</span></span>
              </button>
            ))}</div>
          </div>
        ))}
        {link && <form className="ed-ask-link" onSubmit={e => { e.preventDefault(); if (text.trim()) onLink?.(text.trim()) }}>
          <Link2 size={14} aria-hidden />
          <input value={text} onChange={e => setText(e.target.value)} placeholder={link} aria-label={link} />
          <button type="submit" disabled={!text.trim()}>{linkHint}</button>
        </form>}
      </>}
    </div>
  )
}

/** Picks files from this computer; `accept` as for an input. Call `open` from a click. */
export function usePicker(accept: string, onFiles: (files: File[]) => void, multiple = false) {
  const input = useRef<HTMLInputElement>(null)
  const el = <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f) }} />
  return { el, open: () => input.current?.click() }
}

const MAX_VIDEO = 1024 * 1024 * 1024

/**
 * Every place a picture or video can come from: this computer, kept in the GitHub backup, Google Drive or Google Photos,
 * or one that is already in Drive or Photos, copied into the project. A service that isn't connected is asked for first.
 * Picked a video in a picture block, or the other way round: the block becomes that kind.
 */
export function useSources(media: 'image' | 'video', { node, updateAttributes, editor, getPos }: Pick<ReactNodeViewProps, 'node' | 'updateAttributes' | 'getPos'> & { editor: Editor }) {
  const doc = useContext(DocContext)
  const google = useGoogle()
  // Where a video picked in Google goes: where files go by default. Pictures are small, and stay with the doc.
  const usual = useFileStore()
  const place = { projectId: doc?.projectId ?? null, folderId: doc?.folderId ?? null }
  const [busy, setBusy] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const stop = useRef<AbortController | null>(null)
  // The block is gone, or the doc closed: nobody is waiting for the pick any more.
  useEffect(() => () => stop.current?.abort(), [])

  const show = (made: Doc, type: 'image' | 'video') => {
    const src = `file:${made.id}`
    if (type === node.type.name) return updateAttributes({ src })
    const at = getPos()
    if (at !== undefined) editor.chain().insertContentAt({ from: at, to: at + node.nodeSize }, { type, attrs: { src } }).run()
  }
  const what = media === 'image' ? 'picture' : 'video'
  // From this computer. A picture too big to keep is made smaller here, a video always is.
  const into = useRef<FileStore>('github')
  const picker = usePicker(`${media}/*`, async ([f]) => {
    if (media === 'video' && f.size > MAX_VIDEO) return toast(`${f.name} is ${fileSize(f.size)}, too big to compress here.`)
    setBusy(media === 'video' ? 'Making the video smaller and adding it…' : 'Adding the picture…')
    try {
      const [made] = await attachFiles(place, [media === 'image' ? await webPicture(f, MAX_FILE_BYTES) : f], into.current, undefined, undefined, undefined, { embed: true })
      if (made) show(made, media)
    } catch (e) { toast((e as Error).message) } finally { setBusy(null) }
  })
  const uploadTo = async (store: FileStore) => {
    const had = store === 'github' || !!google?.services.includes('drive')
    if (!had && !await connectServices(['drive'])) return
    into.current = store
    // Chrome opens a file window only right after a click, and Google's window may have come in between.
    if (had || navigator.userActivation?.isActive) picker.open()
    else useUi.getState().toast({ text: 'Google Drive is ready. Choose it again.' })
  }
  const upload = useAddPhotos(place, { accept: `${media}/*`, onAdded: made => show(made, media) })
  const work = async (from: 'drive' | 'photos', get: () => Promise<File | undefined>) => {
    setBusy(`Adding the ${what} from Google ${from === 'drive' ? 'Drive' : 'Photos'}…`)
    try {
      const got = await get()
      if (!got) return
      const video = got.type.startsWith('video/')
      if (!video && !got.type.startsWith('image/')) return toast(`${got.name} isn’t a picture or a video.`)
      const file = video ? got : await webPicture(got, MAX_FILE_BYTES)
      const [made] = await attachFiles(place, [file], video ? usual : 'github', from === 'photos' ? 'photos' : undefined, undefined, undefined, { embed: true })
      if (made) show(made, video ? 'video' : 'image')
    } catch (e) {
      const { name, code, message } = e as Error & { code?: string }
      if (name !== 'AbortError') useUi.getState().toast({ text: message, tone: code === 'cancelled' ? undefined : 'error' })
    } finally { setBusy(null); setWaiting(false) }
  }
  const ready = async (service: 'drive' | 'photos') => !!google?.services.includes(service) || connectServices([service])
  const fromDrive = async () => {
    if (!await ready('drive')) return
    pickFromDrive(media, (f: DriveFile) => void work('drive', async () => {
      if (Number(f.size ?? 0) > MAX_VIDEO) throw new Error(`${f.name} is ${fileSize(Number(f.size))}, too big to bring in here.`)
      return new File([await driveDownload(f.id) as BlobPart], f.name, { type: f.mimeType })
    }))
  }
  const fromPhotos = async () => {
    if (!await ready('photos')) return
    const going = stop.current = new AbortController()
    void work('photos', async () => (await pickFromPhotos({ forDoc: true, signal: going.signal, onWaiting: () => setWaiting(true), onProgress: () => setWaiting(false) }))[0])
  }
  const on = (service: 'drive' | 'photos', hint: string, not: string) => (google?.services.includes(service) ? hint : not)
  const all: SourceGroup[] = [
    { title: 'Upload from this computer to', sources: [
      { icon: <Github size={18} />, label: 'GitHub backup', hint: 'With the rest of your DevFlow', run: () => void uploadTo('github') },
      { icon: <HardDrive size={18} />, label: 'Google Drive', of: 'drive', hint: on('drive', 'In its DevFlow folder', 'Connect it to keep it there'), run: () => void uploadTo('drive') },
      { icon: <Images size={18} />, label: 'Google Photos', of: 'photos', hint: on('photos', 'With your own photos', 'Connect it to keep it there'), run: () => void upload.choose() },
    ] },
    { title: 'Or pick one from', sources: [
      { icon: <HardDrive size={18} />, label: 'Google Drive', of: 'drive', hint: on('drive', `A ${what} you have there`, 'Connect it to pick one'), run: () => void fromDrive() },
      { icon: <Images size={18} />, label: 'Google Photos', of: 'photos', hint: on('photos', media === 'image' ? 'One of your photos' : 'One of your videos', 'Connect it to pick one'), run: () => void fromPhotos() },
    ] },
  ]
  const groups = sourcesOn(all)
  const working: Working | null = waiting ? { text: 'Pick in the Google Photos tab, then press Done.', stop: () => stop.current?.abort() }
    : upload.busy ? { text: `Adding the ${what} to Google Photos…` } : busy ? { text: busy } : null
  return { groups, working, pickers: <>{picker.el}{upload.picker}</> }
}
