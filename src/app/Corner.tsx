import React, { useState } from 'react'
import { ChevronDown, Loader2, X } from 'lucide-react'
import { Button, IconButton } from '../ui'
import { fileSize, plural } from './format'
import { undo } from './hooks'
import { useUi } from './state'
import { TimerPill } from '../features/routine/Focus'
import { useUploads, type Upload, type UploadStep } from './uploads'

/** The bottom right corner, over every page: what just happened, under it the files on their way, then the focus timer. */
export function Corner() {
  return <div className="corner"><Toasts /><Uploads /><TimerPill /></div>
}

function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts" role="status" aria-live="polite">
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
