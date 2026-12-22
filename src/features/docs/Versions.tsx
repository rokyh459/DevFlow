import React, { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { github } from '../../core/github/client'
import type { Doc, Note } from '../../core/model/schemas'
import { deserializeRecord, pathFor } from '../../core/sync/files'
import { db } from '../../database/db'
import { ago } from '../../app/format'
import { act, useBusy, useRecord } from '../../app/hooks'
import { Button, Ghost, openWindow, WindowForm } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { DocView } from './DocView'
import { PageFrame } from './PageFrame'

const VERSIONS = [0, 1, 2, 3].map(i => ({ sha: `${i}`, date: new Date(Date.now() - i * 864e5).toISOString() }))
/** Earlier versions, read from the backup repo's commits. */
function Versions({ type, record: opened, onClose }: { type: 'doc' | 'note'; record: Doc | Note; onClose: () => void }) {
  const doc = (useRecord(type, opened.id) as Doc | Note | null | undefined) ?? opened  // it can change while this is open
  const [list, setList] = useState<{ sha: string; date: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ sha: string; body: string } | null>(null)
  const [busy, run] = useBusy()
  const source = async () => { const c = await db.backup.get('backup'); if (!c) throw new Error('There is no backup yet.'); return { gh: await github(), ref: { owner: c.owner, repo: c.repo }, branch: c.branch } }
  // On the workspace's own branch: a repo can hold several workspaces' backups.
  useEffect(() => { source().then(({ gh, ref, branch }) => gh.history(ref, pathFor(type, doc), branch)).then(setList, e => setError((e as Error).message)) }, [doc.id])
  const open = (sha: string) => run(async () => {
    const { gh, ref } = await source()
    const text = await gh.getFile(ref, pathFor(type, doc), sha)
    if (text === null) throw new Error('That version can’t be read.')
    setPicked({ sha, body: String(deserializeRecord(text, 'format' in doc ? doc.format : 'md').body ?? '') })
  })
  return (
    <WindowForm size="xl" title={`Earlier versions of “${doc.title || 'this note'}”`} description={`One for every backup in which this ${type} changed.`}
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" disabled={!picked || picked.body === doc.body} loading={busy} onClick={() => run(async () => { if (await act(`${type}.update`, { id: doc.id, body: picked!.body })) onClose() })}>Bring this version back</Button></>}>
      {error ? <p className="notice red">{error}</p> : <Ghost on={!list}>{list && !list.length ? <p className="muted">Nothing yet. The first version is kept with the next backup.</p> : (
        <div className="versions">
          <ol>{(list ?? VERSIONS).map((v, i) => <li key={v.sha}><button type="button" aria-pressed={picked?.sha === v.sha} onClick={() => open(v.sha)}>{i === 0 ? 'Latest backup' : ago(v.date)}<span className="faint">{new Date(v.date).toLocaleString()}</span></button></li>)}</ol>
          <div className="doc-preview">{picked ? !('format' in doc) ? <Markdown source={picked.body} />  : doc.format === 'page' ? <PageFrame key={picked.sha} html={picked.body} title={doc.title} /> : <DocView key={picked.sha} doc={{ ...doc, body: picked.body }} /> : <p className="muted">Pick a version to read it.</p>}</div>
        </div>
      )}</Ghost>}
    </WindowForm>
  )
}

/** The versions of a doc or note, in a window of its own. */
export const openVersions = (type: 'doc' | 'note', record: Doc | Note) =>
  openWindow(close => <Versions type={type} record={record} onClose={close} />, { id: `versions-${record.id}`, icon: <History size={16} /> })
