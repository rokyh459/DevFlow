import { useMemo, useState } from 'react'
import { Download, ImageOff, Paperclip } from 'lucide-react'
import { mailFile, type Mail, type MailFile } from '@devflow/core/google/api'
import { downloadFiles } from '@devflow/kit/downloads/downloads'
import { Bundle, safeName } from '@devflow/core/export/bundle'
import { fileSize } from '@devflow/kit/data/format'
import { Thumb } from '@devflow/kit/layout/Thumb'
import { MAX_PICTURE, isPicture, pictureType } from '@devflow/core/media/thumb'
import { Button } from '@devflow/ui'
import { PageFrame } from '@devflow/kit/files/PageFrame'
import { isDesigned, originalHtml, readingHtml, textHtml } from '../mailHtml'
import { address, senderName, when } from './marks'

/** Senders whose pictures load without asking, on this device. */
const TRUSTED = 'devflow-mail-pictures'
const trustedSenders = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(TRUSTED) ?? '[]')) } catch { return new Set<string>() } }
const trustSender = (s: string) => localStorage.setItem(TRUSTED, JSON.stringify([...trustedSenders().add(s)].slice(-500)))
/** Pictures in mail load like in Gmail unless turned off on this device. */
const PICTURES_OFF = 'devflow-mail-pictures-off'
const picturesOff = () => localStorage.getItem(PICTURES_OFF) === '1'

export function Message({ m, startOpen }: { m: Mail; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  // Designed mail shows as it was sent; written mail in DevFlow's own type. Either can be switched.
  const [original, setOriginal] = useState(() => !!m.html && isDesigned(m.html))
  const sender = address(m.from).toLowerCase()
  const [pictures, setPictures] = useState(() => !picturesOff() || trustedSenders().has(sender))
  const page = useMemo(() => (open && original && m.html ? originalHtml(m.html, pictures) : ''), [open, original, m.html, pictures])
  const read = useMemo(() => (!open ? null : m.html ? readingHtml(m.html) : { html: textHtml(m.text ?? ''), pictures: 0 }), [open, m.html, m.text])
  const date = new Date(m.date)
  return (
    <article className="g-message" data-open={open || undefined}>
      <button type="button" className="g-message-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="g-face" aria-hidden="true">{senderName(m.from).slice(0, 1).toUpperCase()}</span>
        <span className="g-message-who"><strong>{senderName(m.from)}</strong>{open ? <span className="faint">{address(m.from) !== senderName(m.from) ? address(m.from) : ''}</span> : null}
          <span className="muted g-message-line">{open ? `to ${m.to.split(',').map(senderName).join(', ')}${m.cc ? `, cc ${m.cc.split(',').map(senderName).join(', ')}` : ''}` : m.snippet}</span></span>
        <time className="faint" title={m.date}>{Number.isNaN(date.getTime()) ? '' : when(date.getTime())}</time>
      </button>
      {open && read && <div className="g-message-body">
        {original && read.pictures > 0 && !pictures && <p className="g-pictures">
          <ImageOff size={14} aria-hidden="true" /><span>Pictures are off, so {senderName(m.from)} can’t tell you opened this.</span>
          <button type="button" className="link-btn" onClick={() => setPictures(true)}>Show pictures</button>
          <button type="button" className="link-btn" onClick={() => { trustSender(sender); setPictures(true) }}>Always from this sender</button>
          <button type="button" className="link-btn" onClick={() => { localStorage.removeItem(PICTURES_OFF); setPictures(true) }}>Always show pictures</button></p>}
        {original ? <div className="g-original-box"><PageFrame fit className="g-original" html={page} title={m.subject} /></div> : <div className="mail-read" dangerouslySetInnerHTML={{ __html: read.html || '<p>This message has no text.</p>' }} />}
        {m.html && <p className="g-look"><button type="button" className="link-btn" onClick={() => setOriginal(!original)}>{original ? 'Show as plain text' : 'Show as it was sent'}</button>
          {original && read.pictures > 0 && pictures && !trustedSenders().has(sender) && <button type="button" className="link-btn" onClick={() => { localStorage.setItem(PICTURES_OFF, '1'); setPictures(false) }}>Don’t load pictures</button>}
          {!original && read.pictures > 0 && <span className="faint">{read.pictures === 1 ? '1 picture' : `${read.pictures} pictures`} not loaded, so the sender can’t tell you opened it.</span>}</p>}
        {!!m.files?.length && <ul className="g-attached" aria-label="Attachments">{m.files.map(f => <Attachment key={f.id} mail={m} file={f} />)}
          {m.files.length > 1 && <li><Button size="s" variant="ghost" icon={<Download size={13} />} onClick={() => void saveAttachments(m, m.files!)}>Download all</Button></li>}</ul>}
      </div>}
    </article>
  )
}

const saveAttachments = (mail: Mail, files: MailFile[]) => downloadFiles(files.length === 1 ? files[0].name : `${mail.subject || 'Mail'} attachments`, () => {
  const out = new Bundle()
  for (const f of files) out.add('', safeName(f.name), () => mailFile(mail.id, f.id), f.mime, f.size)
  return out.files
})

function Attachment({ mail, file }: { mail: Mail; file: MailFile }) {
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    await saveAttachments(mail, [file])
    setBusy(false)
  }
  // Gmail gives an attachment a new id every time, so its name and size stand for it.
  const picture = isPicture(file.name, file.mime) && file.size <= MAX_PICTURE ? { id: `mail:${mail.id}:${file.name}:${file.size}`, read: async () => new Blob([await mailFile(mail.id, file.id) as BlobPart], { type: pictureType(file.name, file.mime) }) } : null
  return <li><Button size="s" icon={<Thumb className="small" picture={picture} icon={<Paperclip size={13} />} />} loading={busy} onClick={save} title={`Download ${file.name}`}><span className="g-name">{file.name}</span><span className="faint">&nbsp;{fileSize(file.size)}</span></Button></li>
}
