import { useEffect, useState } from 'react'
import { File, FileImage, FileVideo, HardDrive } from 'lucide-react'
import { driveBrowse, type DriveFile } from '../../core/google/api'
import { seesWholeDrive } from '../../core/google/auth'
import { connectServices, useGoogle, useGooglePages } from '../../app/google'
import { Button, Field, Ghost, Input, WindowForm, openWindow } from '../../ui'
import { Trouble } from './Google'

/** Pictures, videos, or with `file` anything that can be copied. */
type Media = 'image' | 'video' | 'file'

/** Pictures, videos or any files in Google Drive, newest first, to pick one from. */
export const pickFromDrive = (media: Media, onPick: (file: DriveFile) => void) =>
  openWindow(close => <PickDrive media={media} onClose={close} onPick={f => { close(); onPick(f) }} />, { id: `pick-drive-${media}`, icon: <HardDrive size={16} /> })

const SAMPLE: DriveFile[] = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, name: 'A file name.png', mimeType: 'image/png' }))

function PickDrive({ media, onClose, onPick }: { media: Media; onClose: () => void; onPick: (f: DriveFile) => void }) {
  const google = useGoogle()
  const whole = seesWholeDrive(google)
  const [typed, setTyped] = useState('')
  const [text, setText] = useState('')
  useEffect(() => { const t = setTimeout(() => setText(typed.trim()), 300); return () => clearTimeout(t) }, [typed])
  const { items, error, more, loading, reload } = useGooglePages<DriveFile>('files', google ? `pick:${whole}:${media}:${text}` : null,
    page => driveBrowse('drive', { view: 'recent', media: media === 'file' ? undefined : media, text, limit: 40, page }).then(r => ({ items: media === 'file' ? r.files.filter(f => !f.mimeType.startsWith('application/vnd.google-apps.')) : r.files, next: r.nextPageToken })))
  const things = { image: 'pictures', video: 'videos', file: 'files' }[media]
  return (
    <WindowForm size="l" title={`Pick a ${{ image: 'picture', video: 'video', file: 'file' }[media]} from Google Drive`}
      description="A copy goes in the project. The file in your Drive stays as it is." footer={<Button variant="ghost" onClick={onClose}>Cancel</Button>}>
      <Field label={`Find ${things}`}><Input type="search" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Name of the file" data-autofocus /></Field>
      {google && !whole && <p className="g-pick-note">DevFlow sees only the files it added to your Drive. <button type="button" className="link-btn" onClick={() => void connectServices(['drive'], { wholeDrive: true })}>Show my whole Drive</button></p>}
      {error ? <Trouble error={error} service="drive" retry={reload} /> : items && !items.length
        ? <p className="muted">{text ? `No ${things} found for “${text}”.` : `No ${things} in the files DevFlow can see.`}</p>
        : <Ghost on={!items}><div className="g-pick">{(items ?? SAMPLE).map(f => <Tile key={f.id} file={f} media={media} onPick={onPick} />)}</div></Ghost>}
      {more && <Button size="s" variant="ghost" loading={loading} onClick={more}>Show more</Button>}
    </WindowForm>
  )
}

function Tile({ file, media, onPick }: { file: DriveFile; media: Media; onPick: (f: DriveFile) => void }) {
  // Google's thumbnail addresses run out after a few hours: then the icon stands in.
  const [gone, setGone] = useState(false)
  const Icon = { image: FileImage, video: FileVideo, file: File }[media]
  return (
    <button type="button" className="g-pick-tile" title={file.name} onClick={() => onPick(file)}>
      <span className="g-pick-thumb">{file.thumbnailLink && !gone ? <img src={file.thumbnailLink} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(true)} /> : <Icon size={24} aria-hidden="true" />}</span>
      <span className="g-pick-name">{file.name}</span>
    </button>
  )
}
