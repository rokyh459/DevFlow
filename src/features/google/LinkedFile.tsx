import React, { useState } from 'react'
import { ArrowUpRight, Trash2 } from 'lucide-react'
import { DRIVE_TYPE, driveDownload, driveExport, driveGet, type DriveFile } from '../../core/google/api'
import type { GoogleAccount } from '../../core/google/auth'
import type { Doc } from '../../core/model/schemas'
import { GoogleError } from '../../core/google/auth'
import { useGoogle, useGoogleData } from '../../app/google'
import { act } from '../../app/hooks'
import { Button, ButtonLink, EmptyState, Ghost, Segmented } from '../../ui'
import { DocView, FileShape } from '../docs/DocView'
import { EXPORTED, Shown } from './FilePage'
import { saveDriveFile } from './Files'
import { Connect, Trouble } from './Google'
import { editorUrl, GoogleEditor } from './GoogleEditor'
import { SheetView } from './SheetView'

const MAX_SHOWN = 50 * 1024 * 1024

/** A Drive file among a project's docs: shown from Drive each time, never kept in DevFlow. */
export function LinkedFile({ doc }: { doc: Doc }) {
  const google = useGoogle()
  if (google === undefined) return null
  if (!google?.services.some(s => s === 'drive' || s === 'docs')) {
    return <EmptyState art="docs" title="This file is in Google Drive" actions={<Connect services={['drive', 'docs']}>Connect Google Drive</Connect>}>Connect Google Drive and Docs to open it here.</EmptyState>
  }
  return <Body doc={doc} google={google} />
}

const isDoc = (mime: string) => mime === DRIVE_TYPE.doc || mime === DRIVE_TYPE.sheet || mime === DRIVE_TYPE.slides
function Body({ doc, google }: { doc: Doc; google: GoogleAccount }) {
  const id = doc.file!.driveId!
  const service = isDoc(doc.file!.mime) && google.services.includes('docs') ? 'docs' : google.services.includes('drive') ? 'drive' : 'docs'
  const meta = useGoogleData<DriveFile>('files', `file:${id}`, () => driveGet(service, id))
  const f = meta.data
  const [plain, setPlain] = useState(false)
  const editor = f && editorUrl(f)
  const inGoogle = !!editor && !plain
  const sheet = f?.mimeType === DRIVE_TYPE.sheet
  const other = !!f && f.mimeType.startsWith('application/vnd.google-apps.') && !sheet && !EXPORTED[f.mimeType]
  const big = !!f && Number(f.size ?? 0) > MAX_SHOWN
  const body = useGoogleData<Uint8Array>('files', f && !inGoogle && !sheet && !other && !big ? `body:${id}:${f.modifiedTime}` : null, () => (EXPORTED[f!.mimeType] ? driveExport(service, id, EXPORTED[f!.mimeType]) : driveDownload(id, service)))
  const gone = meta.error instanceof GoogleError && (meta.error.status === 404 || meta.error.status === 403)
  if (gone) {
    return <EmptyState art="missing" title="DevFlow can’t open this file any more" actions={<Button icon={<Trash2 size={14} />} onClick={() => act('doc.delete', { id: doc.id })}>Remove from the project</Button>}>
      It was deleted in Google Drive, or the person who shared it took it back. Removing it here leaves Drive as it is.
    </EmptyState>
  }
  if (!f) return meta.error ? <Trouble error={meta.error} service={service} retry={meta.reload} /> : <Ghost><FileShape name={doc.file!.name} mime={EXPORTED[doc.file!.mime] ?? doc.file!.mime} /></Ghost>
  const editable = f.capabilities?.canEdit !== false && !f.trashed
  return (
    <div className="g-linked">
      <div className="g-linked-bar">
        <span className="faint">In Google Drive{f.trashed ? ', in its trash' : ''}. Changes are saved there.</span>
        <span className="page-spacer" />
        {editor && <Segmented size="s" label="Show" value={plain ? 'plain' : 'google'} onChange={v => setPlain(v === 'plain')} options={[{ value: 'google', label: 'Document' }, { value: 'plain', label: 'Plain' }]} />}
        {f.webViewLink && <ButtonLink size="s" variant="ghost" href={f.webViewLink} target="_blank" rel="noreferrer" icon={<ArrowUpRight size={13} />}>Open in Google</ButtonLink>}
      </div>
      {body.error && <Trouble error={body.error} service={service} retry={body.reload} />}
      {inGoogle ? <GoogleEditor file={f} url={editor} /> : sheet ? <SheetView id={id} canEdit={editable && google.services.includes('docs')} service={service} />
        : other || big ? <div className="card file-other"><p>{big ? 'This file is too big to show here.' : 'DevFlow can’t show this kind of Google file.'}</p>{f.webViewLink && <ButtonLink href={f.webViewLink} target="_blank" rel="noreferrer">Open in Google</ButtonLink>}</div>
          : (body.data || !body.error) && <Ghost on={!body.data}>{!body.data ? <FileShape name={f.name} mime={EXPORTED[f.mimeType] ?? f.mimeType} />
            : f.mimeType === DRIVE_TYPE.doc ? <DocView doc={{ projectId: doc.projectId, title: f.name, format: 'md', body: new TextDecoder().decode(body.data) }} copyable />
              : <Shown file={f} bytes={body.data} onDownload={() => saveDriveFile(service, f)} />}</Ghost>}
    </div>
  )
}
