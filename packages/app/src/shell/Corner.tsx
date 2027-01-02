import React, { useState } from 'react'
import { ChevronDown, Download as DownloadIcon, Loader2, X } from 'lucide-react'
import { Button, IconButton } from '@devflow/ui'
import { fileSize, plural } from '@devflow/kit/data/format'
import { undo } from '@devflow/kit/data/hooks'
import { useDownloads } from '@devflow/kit/downloads/downloads'
import { useUi } from '@devflow/kit/data/state'
import { Slot } from '@devflow/kit/registry/slots'
import { useUploads, type Upload, type UploadStep } from '@devflow/kit/files/uploads'

/** The bottom right corner, over every page: what just happened, under it the files on their way, then what modules keep there (the focus timer). */
export function Corner() {
  return <div className="corner"><Toasts /><Uploads /><Downloads /><Slot name="corner" /></div>
}

/** Private: what one says may be the name of a password's field, and after a reload it is over anyway. */
function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts" role="status" aria-live="polite" data-private>
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          <span>{t.text}</span>
          {!!t.undo?.length && <Button small variant="quiet" onClick={() => { dismiss(t.id); undo(t.undo!) }}>Undo</Button>}
          {t.action && <Button small variant="quiet" onClick={() => { dismiss(t.id); t.action!.run() }}>{t.action.label}</Button>}
          <IconButton small label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></IconButton>
        </div>
      ))}
    </div>
  )
}

const WORDS: Record<UploadStep, string> = {
  waiting: 'Waiting', fetching: 'Getting it from Google', compressing: 'Compressing', drive: 'Uploading to Google Drive',
  photos: 'Uploading to Google Photos', saving: 'Saving', backup: 'Backing up to GitHub',
}

function Uploads() {
  const list = useUploads(s => s.list)
  const [open, setOpen] = useState(true)
  if (!list.length) return null
  // What is moving first, then the queue.
  const rows = [...list].sort((a, b) => Number(a.step === 'waiting') - Number(b.step === 'waiting'))
  return (
    <section className="uploads" aria-label="Files being added">
      <header className="uploads-head">
        <Loader2 size={15} className="faint spin" aria-hidden="true" />
        <strong>Adding {plural(list.length, 'file')}</strong>
        <IconButton small label={open ? 'Hide the files' : 'Show the files'} aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={14} className="uploads-fold" /></IconButton>
      </header>
      {/* Stays there while folded, so it can open and close smoothly; inert keeps the keyboard out of it. */}
      <div className="uploads-body" data-open={open || undefined} ref={el => { if (el) el.inert = !open }}>
        <div><ul className="uploads-list">{rows.map(u => <UploadRow key={u.id} u={u} />)}</ul></div>
      </div>
    </section>
  )
}

/** What is being downloaded, once it takes longer than a moment. */
function Downloads() {
  const list = useDownloads(s => s.list)
  if (!list.length) return null
  return (
    <section className="uploads" aria-label="Downloads">
      <header className="uploads-head"><DownloadIcon size={15} className="faint" aria-hidden="true" /><strong>{list.length === 1 ? 'Downloading' : `${list.length} downloads`}</strong></header>
      <ul className="uploads-list">{list.map(d => {
        const known = d.total !== null && d.total > 1 && !d.packing
        return (
          <li key={d.id} className="upload-row">
            <div className="upload-main">
              <span className="upload-name" title={d.name}>{d.name}</span>
              <span className="upload-step num">{d.packing ? 'Packing the .zip' : d.total === null ? 'Finding the files' : known ? `${d.done} of ${plural(d.total, 'file')}` : 'Getting the file'}</span>
            </div>
            <IconButton small label={`Stop downloading ${d.name}`} onClick={() => d.abort.abort()}><X size={13} /></IconButton>
            <span className="upload-bar" data-unknown={!known || undefined} style={{ '--p': known ? `${Math.round((d.done / d.total!) * 100)}%` : '0%' } as React.CSSProperties}
              role="progressbar" aria-label={`Downloading ${d.name}`} aria-valuenow={known ? d.done : undefined} aria-valuemin={0} aria-valuemax={known ? d.total! : undefined} />
          </li>
        )
      })}</ul>
    </section>
  )
}

function UploadRow({ u }: { u: Upload }) {
  const percent = u.progress === null ? null : Math.min(100, Math.round(u.progress * 100))
  const uploading = u.step === 'drive' || u.step === 'photos'
  // Everything is sent, and Google is still taking it in.
  const finishing = uploading && percent === 100
  const how = finishing ? 'finishing' : percent === null ? null : uploading && u.size ? `${fileSize(u.size * u.progress!)} of ${fileSize(u.size)}` : `${percent}%`
  // Once it is saved here there is nothing to stop: Undo takes it back.
  const stoppable = !['saving', 'backup', 'fetching'].includes(u.step)
  return (
    <li className="upload-row" data-waiting={u.step === 'waiting' || undefined}>
      <div className="upload-main">
        <span className="upload-name" title={u.name}>{u.name}</span>
        <span className="upload-step num">{WORDS[u.step]}{how && ` · ${how}`}</span>
      </div>
      {stoppable && <IconButton small label={`Cancel ${u.name}`} onClick={() => u.abort.abort()}><X size={13} /></IconButton>}
      {u.step !== 'waiting' && <span className="upload-bar" data-unknown={percent === null || finishing || undefined} style={{ '--p': `${percent ?? 0}%` } as React.CSSProperties}
        role="progressbar" aria-label={`${WORDS[u.step]}: ${u.name}`} aria-valuenow={percent ?? undefined} aria-valuemin={0} aria-valuemax={100} />}
    </li>
  )
}
