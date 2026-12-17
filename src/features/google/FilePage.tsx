import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Pencil, RotateCcw, TriangleAlert } from 'lucide-react'
import { DRIVE_TYPE, driveDownload, driveExport, driveGet, isTextFile, type DriveFile } from '../../core/google/api'
import type { GoogleAccount } from '../../core/google/auth'
import { bytesToBase64 } from '../../core/github/client'
import { ago, fileSize } from '../../app/format'
import { googleAct, useGoogleData } from '../../app/google'
import { GOOGLE } from '../../app/nav'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { Page } from '../../app/Shell'
import { Button, ButtonLink, ModalPresence, Segmented, Skeleton } from '../../ui'
import { DocView, FileContents } from '../docs/DocView'
import { PdfView } from '../docs/PdfView'
import { FileMenu, MoveTo, isFolder, kindOf, saveDriveFile } from './Files'
import { editorUrl, GoogleEditor } from './GoogleEditor'
import { useFilePlaces } from './links-ui'
import { Reload, Trouble } from './Google'
import { SheetView } from './SheetView'

const MAX_SHOWN = 50 * 1024 * 1024
export const EXPORTED: Record<string, string> = { [DRIVE_TYPE.doc]: 'text/markdown', [DRIVE_TYPE.slides]: 'application/pdf' }

/**
 * One file from Drive, shown here. A Doc, a Sheet, Slides or an Office file opens in Google's own editor, as it really
 * looks; ?view=plain shows only its text or cells, in DevFlow's look. Anything else is shown as DevFlow shows its own
 * files. ?edit=1 edits a text file; ?edit=markdown writes a Doc as Markdown.
 */
export function FilePage({ id, service, google }: { id: string; service: 'drive' | 'docs'; google: GoogleAccount }) {
  const meta = useGoogleData<DriveFile>('files', `file:${id}`, () => driveGet(service, id))
  const f = meta.data
  const places = useFilePlaces()
  const [moving, setMoving] = useState(false)
  const sheet = f?.mimeType === DRIVE_TYPE.sheet
  const doc = f?.mimeType === DRIVE_TYPE.doc
  const other = !!f && f.mimeType.startsWith('application/vnd.google-apps.') && !sheet && !EXPORTED[f.mimeType]
  const big = !!f && Number(f.size ?? 0) > MAX_SHOWN
  const { params } = useRoute()
  const edit = params.get('edit')
  const editor = f && editorUrl(f)
  const inGoogle = !!editor && params.get('view') !== 'plain' && edit !== 'markdown'
  // Read again only when the file itself has changed.
  const body = useGoogleData<Uint8Array>('files', f && !inGoogle && !sheet && !other && !big && !isFolder(f) ? `body:${id}:${f.modifiedTime}` : null, () => (EXPORTED[f!.mimeType] ? driveExport(service, id, EXPORTED[f!.mimeType]) : driveDownload(id, service)))
  const nav = GOOGLE.find(n => n.path === `google/${service}`)!
  const back = `google/${service}`
  const crumbs = [{ label: nav.label, href: href(back) }]
  useEffect(() => { if (f && isFolder(f)) navigate(`google/drive/${id}`) }, [f])

  const error = meta.error ?? body.error
  const retry = () => { meta.reload(); body.reload() }
  if (!f) return <Page title="File" crumbs={crumbs}>{error ? <Trouble error={error} service={service} retry={retry} /> : <Skeleton rows={6} />}</Page>
  // Docs also needs its own permission here, for the agents' rules; a text file only needs Drive.
  const canEdit = f.capabilities?.canEdit !== false && !f.trashed && ((doc && google.services.includes('docs')) || (!doc && !EXPORTED[f.mimeType] && !sheet && !other && service === 'drive' && isTextFile(f)))
  const text = () => new TextDecoder().decode(body.data)
  const look = editor && <Segmented size="s" label="Show" value={inGoogle ? 'google' : 'plain'} onChange={v => setParam('view', v === 'plain' ? v : null)} options={[{ value: 'google', label: 'Document' }, { value: 'plain', label: 'Plain' }]} />
  const menu = <FileMenu file={f} markdown={doc && canEdit} places={places.get(id)} service={service} onMove={() => setMoving(true)} onGone={() => navigate(back)} />
  const move = <ModalPresence>{moving && <MoveTo files={[f]} service={service} onClose={() => setMoving(false)} />}</ModalPresence>
  if (inGoogle) {
    return (
      <Page title={f.name} crumbs={crumbs} views={look} actions={<>
        <ButtonLink href={f.webViewLink ?? editor} target="_blank" rel="noreferrer" icon={<ArrowUpRight size={13} />}>Open in Google</ButtonLink>
        {menu}</>}>
        <GoogleEditor file={f} url={editor} />
        {move}
      </Page>
    )
  }
  if (edit && canEdit && body.data) return <TextEditor file={f} text={text()} doc={doc} crumbs={crumbs} />
  return (
    <Page title={f.name} crumbs={crumbs} views={look} meta={[kindOf(f).label, f.size && fileSize(Number(f.size)), f.modifiedTime && `changed ${ago(f.modifiedTime)}`].filter(Boolean).join(' · ')} actions={<>
      <Reload loading={meta.loading || body.loading} onClick={retry} />
      {f.webViewLink && <ButtonLink href={f.webViewLink} target="_blank" rel="noreferrer" icon={<ArrowUpRight size={13} />}>Open in Google</ButtonLink>}
      {!editor && canEdit && <Button icon={<Pencil size={13} />} disabled={!body.data} onClick={() => setParam('edit', '1')}>Edit</Button>}
      {menu}</>}>
      {f.trashed && <div className="notice amber"><TriangleAlert size={15} /><div className="g-trouble"><span>This file is in the Drive trash. Google deletes it for good after 30 days.</span><Button size="s" icon={<RotateCcw size={13} />} onClick={() => googleAct('drive.restore', { fileId: id })}>Take it out</Button></div></div>}
      {error && <Trouble error={error} service={service} retry={retry} />}
      {sheet ? <SheetView id={id} canEdit={f.capabilities?.canEdit !== false && !f.trashed && google.services.includes('docs')} service={service} />
        : other || big ? <div className="card file-other"><p>{big ? `This file is ${fileSize(Number(f.size))}, too big to show here.` : 'DevFlow can’t show this kind of Google file.'}</p>{big ? <Button onClick={() => saveDriveFile(service, f)}>Download</Button> : <ButtonLink href={f.webViewLink} target="_blank" rel="noreferrer">Open it in Google</ButtonLink>}</div>
          : !body.data ? !error && <Skeleton rows={8} />
            : doc ? <DocView doc={{ projectId: null, title: f.name, format: 'md', body: text() }} copyable />
              : <Shown file={f} bytes={body.data} onDownload={() => saveDriveFile(service, f)} />}
      {move}
    </Page>
  )
}

export const Shown = React.memo(function Shown({ file, bytes, onDownload }: { file: DriveFile; bytes: Uint8Array; onDownload: () => void }) {
  const data = React.useMemo(() => bytesToBase64(bytes), [bytes])
  return file.mimeType === DRIVE_TYPE.slides ? <PdfView data={data} title={file.name} onDownload={onDownload} />
    : <FileContents data={data} name={file.name} mime={file.mimeType} title={file.name} onDownload={onDownload} />
}, (a, b) => a.bytes === b.bytes && a.file.name === b.file.name)

/** A Google Doc as Markdown, or a text file as it is: the text on the left, a Doc's look on the right. */
function TextEditor({ file, text, doc, crumbs }: { file: DriveFile; text: string; doc: boolean; crumbs: { label: string; href: string }[] }) {
  const started = useRef({ text, at: file.modifiedTime })
  const [body, setBody] = useState(text)
  const [shown, setShown] = useState(text)
  const [busy, setBusy] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShown(body), 250); return () => clearTimeout(t) }, [body])
  const dirty = body !== started.current.text
  const leave = () => setParam('edit', null)
  const save = async () => {
    if (!dirty) return leave()
    setBusy(true)
    const ok = await googleAct(doc ? 'docs.write' : 'drive.write', doc ? { documentId: file.id, markdown: body } : { fileId: file.id, text: body })
    setBusy(false)
    if (ok) leave()
  }
  return (
    <Page title={file.name} crumbs={crumbs} meta={dirty ? 'Not saved yet' : undefined} actions={<>
      <Button variant="ghost" onClick={leave}>{dirty ? 'Discard' : 'Close'}</Button>
      <Button variant="primary" loading={busy} onClick={save}>Save to Google</Button></>}>
      {file.modifiedTime !== started.current.at && <p className="notice amber"><TriangleAlert size={15} /><span>This file was changed in Google while you were editing. Saving replaces that version. <button type="button" className="link-btn" onClick={() => { started.current = { text, at: file.modifiedTime }; setBody(text) }}>Load it instead</button></span></p>}
      {doc && <p className="hint-line"><span>You’re editing the Doc as Markdown. Saving replaces its text: comments, and formatting Markdown has no word for (colours, fonts, page layout), are lost. Google keeps the earlier version under File → Version history. For a styled Doc, close this and write in Google’s own editor.</span></p>}
      <div className={doc ? 'doc-editor' : 'doc-editor g-plain'}>
        <textarea className="textarea code-edit" aria-label={file.name} value={body} autoFocus onChange={e => setBody(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); void save() } }} />
        {doc && <div className="doc-preview"><DocView doc={{ projectId: null, title: file.name, format: 'md', body: shown }} /></div>}
      </div>
    </Page>
  )
}
