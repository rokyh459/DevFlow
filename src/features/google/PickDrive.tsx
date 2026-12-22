import { Fragment, useEffect, useState } from 'react'
import { ChevronRight, File, FileImage, FileVideo, HardDrive } from 'lucide-react'
import { driveBrowse, type DriveFile } from '../../core/google/api'
import { seesWholeDrive } from '../../core/google/auth'
import { connectServices, useGoogle, useGooglePages } from '../../app/google'
import { Button, Field, Ghost, Input, Segmented, WindowForm, openWindow } from '../../ui'
import { isFolder, kindOf } from './Files'
import { Trouble } from './Google'

/** Pictures, videos, with `file` anything that can be copied, or with `link` anything at all: a Google Doc has no file to copy. */
type Media = 'image' | 'video' | 'file' | 'link'
type Tab = 'recent' | 'shared'

/** One page to pick from. Google's own files are left out where a copy is made, so a page of nothing else is read past. */
async function readFiles(media: Media, tab: Tab, folder: string | undefined, text: string, page?: string) {
  const find = { view: folder ? 'folder' as const : tab, folder, text, media: media === 'image' || media === 'video' ? media : undefined,
    folders: !text && (!!folder || tab === 'shared'), order: !folder && tab === 'shared' ? 'sharedWithMeTime desc' : undefined, limit: 40 }
  for (let n = 1; ; n++) {
    const r = await driveBrowse('drive', { ...find, page })
    const items = r.files.filter(f => (isFolder(f) ? !text : media !== 'file' || !f.mimeType.startsWith('application/vnd.google-apps.')))
    page = r.nextPageToken
    if (items.length || !page || n === 5) return { items, next: page }
  }
}

/** Pictures, videos or any files in Google Drive, the person's own and those shared with them, to pick one from. */
export const pickFromDrive = (media: Media, onPick: (file: DriveFile) => void) =>
  openWindow(close => <PickDrive media={media} onClose={close} onPick={f => { close(); onPick(f) }} />, { id: `pick-drive-${media}`, icon: <HardDrive size={16} /> })

const SAMPLE: DriveFile[] = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, name: 'A file name.png', mimeType: 'image/png' }))

function PickDrive({ media, onClose, onPick }: { media: Media; onClose: () => void; onPick: (f: DriveFile) => void }) {
  const google = useGoogle()
  const whole = seesWholeDrive(google)
  const [typed, setTyped] = useState('')
  const [text, setText] = useState('')
  useEffect(() => { const t = setTimeout(() => setText(typed.trim()), 300); return () => clearTimeout(t) }, [typed])
  const [tab, setTab] = useState<Tab>('recent')
  /** The shared folders opened, the outermost first. */
  const [path, setPath] = useState<DriveFile[]>([])
  const folder = path[path.length - 1]
  const { items, error, more, loading, reload } = useGooglePages<DriveFile>('files', google ? `pick:${whole}:${media}:${text ? `find:${text}` : folder?.id ?? tab}` : null,
    page => readFiles(media, tab, folder?.id, text, page))
  const things = { image: 'pictures', video: 'videos', file: 'files', link: 'files' }[media]
  const empty = text ? `No ${things} found for “${text}”.` : folder ? `No ${things} in this folder.` : tab === 'shared' ? `No ${things} shared with you.` : `No ${things} in the files DevFlow can see.`
  return (
    <WindowForm size="l" title={`Pick a ${{ image: 'picture', video: 'video', file: 'file', link: 'file' }[media]} from Google Drive`}
      description={media === 'link' ? 'The doc links to the file, which stays in Google Drive.' : 'A copy goes in the project. The file in your Drive stays as it is.'} footer={<Button variant="ghost" onClick={onClose}>Cancel</Button>}>
      <Field label={`Find ${things}`}><Input type="search" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Name of the file" data-autofocus /></Field>
      {google && !whole && <p className="g-pick-note">DevFlow sees only the files it added to your Drive. <button type="button" className="link-btn" onClick={() => void connectServices(['drive'], { wholeDrive: true })}>Show my whole Drive</button></p>}
      {whole && (text ? <p className="g-pick-note">Results from your whole Drive and what is shared with you.</p>
        : <Segmented size="s" label="Show" value={tab} onChange={t => { setTab(t); setPath([]) }} options={[{ value: 'recent', label: 'Recent' }, { value: 'shared', label: 'Shared with me' }]} />)}
      {!text && folder && (
        <nav className="g-path" aria-label="Folder"><button type="button" onClick={() => setPath([])}>Shared with me</button>
          {path.map((f, i) => <Fragment key={f.id}><ChevronRight size={13} aria-hidden="true" />{f === folder ? <span aria-current="page">{f.name}</span> : <button type="button" onClick={() => setPath(path.slice(0, i + 1))}>{f.name}</button>}</Fragment>)}</nav>
      )}
      {error ? <Trouble error={error} service="drive" retry={reload} /> : items && !items.length && !more
        ? <p className="muted">{empty}{media === 'file' && ' Google Docs, Sheets and Slides aren’t listed, because they can’t be copied as files.'}</p>
        : <Ghost on={!items}><div className="g-pick">{(items ?? SAMPLE).map(f => <Tile key={f.id} file={f} media={media} onPick={isFolder(f) ? () => setPath([...path, f]) : onPick} />)}</div></Ghost>}
      {more && <Button size="s" variant="ghost" loading={loading} onClick={more}>Show more</Button>}
    </WindowForm>
  )
}

function Tile({ file, media, onPick }: { file: DriveFile; media: Media; onPick: (f: DriveFile) => void }) {
  // Google's thumbnail addresses run out after a few hours: then the icon stands in.
  const [gone, setGone] = useState(false)
  const Icon = isFolder(file) || media === 'link' ? kindOf(file).icon : { image: FileImage, video: FileVideo, file: File }[media]
  return (
    <button type="button" className="g-pick-tile" title={file.name} onClick={() => onPick(file)}>
      <span className="g-pick-thumb">{file.thumbnailLink && !gone ? <img src={file.thumbnailLink} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(true)} /> : <Icon size={24} aria-hidden="true" />}</span>
      <span className="g-pick-name">{file.name}</span>
    </button>
  )
}
