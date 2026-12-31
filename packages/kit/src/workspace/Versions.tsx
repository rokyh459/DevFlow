import React, { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { backend } from '@devflow/backend'
import type { Doc, Note } from '@devflow/core/model/schemas'
import { ago } from '../data/format'
import { act, useBusy, useRecord } from '../data/hooks'
import { Button, Ghost, openWindow, WindowForm } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { DocView } from '../files/DocView'
import { PageFrame } from '../files/PageFrame'

const VERSIONS = [0, 1, 2, 3].map(i => ({ id: `${i}`, date: new Date(Date.now() - i * 864e5).toISOString() }))
/** Earlier versions, read from where DevFlow keeps everything. */
function Versions({ type, record: opened, onClose }: { type: 'doc' | 'note'; record: Doc | Note; onClose: () => void }) {
  const doc = (useRecord(type, opened.id) as Doc | Note | null | undefined) ?? opened  // it can change while this is open
  const [list, setList] = useState<{ id: string; date: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ id: string; body: string } | null>(null)
  const [busy, run] = useBusy()
  useEffect(() => { backend.versions(type, doc).then(setList, e => setError((e as Error).message)) }, [doc.id])
  const open = (id: string) => run(async () => setPicked({ id, body: await backend.versionText(type, doc, id) }))
  return (
    <WindowForm size="xl" title={`Earlier versions of “${doc.title || 'this note'}”`} description={`One for every backup in which this ${type} changed.`}
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" disabled={!picked || picked.body === doc.body} loading={busy} onClick={() => run(async () => { if (await act(`${type}.update`, { id: doc.id, body: picked!.body })) onClose() })}>Bring this version back</Button></>}>
      {error ? <p className="notice red">{error}</p> : <Ghost on={!list}>{list && !list.length ? <p className="muted">Nothing yet.</p> : (
        <div className="versions">
          <ol>{(list ?? VERSIONS).map((v, i) => <li key={v.id}><button type="button" aria-pressed={picked?.id === v.id} onClick={() => open(v.id)}>{i === 0 ? 'Latest backup' : ago(v.date)}<span className="faint">{new Date(v.date).toLocaleString()}</span></button></li>)}</ol>
          <div className="doc-preview">{picked ? !('format' in doc) ? <Markdown source={picked.body} />  : doc.format === 'page' ? <PageFrame key={picked.id} html={picked.body} title={doc.title} /> : <DocView key={picked.id} doc={{ ...doc, body: picked.body }} /> : <p className="muted">Pick a version to read it.</p>}</div>
        </div>
      )}</Ghost>}
    </WindowForm>
  )
}

/** The versions of a doc or note, in a window of its own. */
export const openVersions = (type: 'doc' | 'note', record: Doc | Note) =>
  openWindow(close => <Versions type={type} record={record} onClose={close} />, { id: `versions-${record.id}`, icon: <History size={16} /> })
