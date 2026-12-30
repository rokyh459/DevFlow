import { isOn } from '@devflow/core/modules/flags'
import React, { useDeferredValue, useMemo, useRef, useState } from 'react'
import { CircleCheck, File as FileIcon, FileInput, TriangleAlert, X } from 'lucide-react'
import { changeApi, loadApi, sendRequest, variablesOf } from '@devflow/core/api/client'
import { countFolders, detect, hasScripts, type Found } from '@devflow/core/api/detect'
import { countRequests, type FolderDraft } from '@devflow/core/api/postman'
import { hideFolderSecrets, hideSecrets, type RequestDraft } from '@devflow/core/api/request'
import type { Variable } from '@devflow/core/api/variables'
import { plural } from '@devflow/kit/data/format'
import { useProjects, useRecords } from '@devflow/kit/data/hooks'
import { projectOptions } from '@devflow/kit/forms/options'
import { useUi } from '@devflow/kit/data/state'
import { Button, IconButton, Select, TextArea, WindowForm, openWindow } from '@devflow/ui'
import { createTree } from '../tree'

/* ── Import ── */

export const openImport = (projectId: string | null, open: (d: RequestDraft) => void) => openWindow(close => <Import projectId={projectId} open={open} close={close} />, { id: 'api-import', icon: <FileInput size={16} /> })
interface Source { name: string; text: string; /** The address it came from. */ at?: string }
type Read = { found: Found; error?: undefined } | { found?: undefined; error: string }
const readSource = (s: Source): Read => { try { return { found: detect(s.text, s) } } catch (e) { return { error: (e as Error).message } } }
/** What was recognised, in a line. */
const sayFound = (f: Found): string => {
  if (f.kind === 'request') return `A cURL command: ${f.request.method} ${f.request.url}`
  if (f.kind === 'address') return 'The file at that address is read first.'
  if (f.kind === 'environment') return `The environment ${f.environment.name}, with ${plural(f.environment.vars.length, 'variable')}`
  const folders = countFolders(f.folder)
  return `${f.from}: ${f.folder.title}, ${plural(countRequests(f.folder), 'request')}${folders ? ` in ${plural(folders, 'folder')}` : ''}${f.left.length ? `, without ${f.left.join(', ')}` : ''}`
}
function Import({ projectId: first, open, close }: { projectId: string | null; open: (d: RequestDraft) => void; close: () => void }) {
  const projects = useProjects() ?? [], collections = useRecords('collection') ?? [], [text, setText] = useState(''), [files, setFiles] = useState<Source[]>([]), [projectId, setProjectId] = useState(first), [error, setError] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false), file = useRef<HTMLInputElement>(null)
  const late = useDeferredValue(text), typed = useMemo(() => (late.trim() ? readSource({ name: '', text: late }) : null), [late]), read = useMemo(() => files.map(readSource), [files])
  const found = (files.length ? read : typed ? [typed] : []).flatMap(r => (r.found ? [r.found] : [])), trees = found.flatMap(f => (f.kind === 'collection' ? [f.folder] : [])), requests = trees.reduce((n, f) => n + countRequests(f), 0)
  const again = trees.filter(t => collections.some(c => !c.parentId && c.title === t.title && c.projectId === projectId)).map(t => t.title)
  /** Its secrets become variables on this computer before any of it is saved. */
  const keep = async (folder: FolderDraft) => {
    const secrets: Variable[] = [], settings = await loadApi(), taken = variablesOf(settings)
    const clean = (f: FolderDraft): FolderDraft => {
      const { folder: safe, secrets: own } = hideFolderSecrets(f, [...taken, ...secrets]); secrets.push(...own)
      return { ...safe, folders: f.folders.map(clean), requests: f.requests.map(r => { const x = hideSecrets(r, [...taken, ...secrets]); secrets.push(...x.secrets); return x.request }) }
    }
    const safe = clean(folder)
    if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
    if (!await createTree(safe, projectId)) throw new Error(`${folder.title} couldn’t be saved.`)
  }
  const add = (list: Source[]) => { setFiles(f => [...f, ...list]); setError('') }
  const addFiles = (list: FileList | null) => { const all = [...(list ?? [])]; if (all.length) void Promise.all(all.map(async f => ({ name: f.name, text: await f.text() }))).then(add, (e: Error) => setError(e.message)) }
  const get = async (url: string) => {
    const a = await sendRequest({ method: 'GET', url, headers: [] })
    if (a.status >= 400) throw new Error(`The server answered ${a.status} ${a.statusText}`.trim() + '. Look at the address.')
    if (a.text === undefined || a.cut) throw new Error('That address has no readable text.')
    add([{ name: url, text: a.text, at: url }]); setText('')
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const now: { from: Source | null; read: Read }[] = files.length ? files.map((from, i) => ({ from, read: read[i] })) : [{ from: null, read: readSource({ name: '', text }) }], wrong = now.find(n => n.read.error)
    if (wrong) { if (!wrong.from) setError(wrong.read.error!); return }
    setBusy(true); setError('')
    const said: string[] = []
    try {
      for (const { from, read: { found: f } } of now) {
        if (f!.kind === 'address') { await get(f!.url); return }
        if (f!.kind === 'request') open({ ...f!.request, projectId })
        else if (f!.kind === 'environment') { const { environment: env } = f!; await changeApi(s => ({ ...s, environments: [...s.environments, env], active: s.active ?? env.id })); said.push(`the environment ${env.name}`) }
        else { await keep(f!.folder); said.push(`${plural(countRequests(f!.folder), 'request')} from ${f!.folder.title}`) }
        // What is in isn't brought in twice when a later one fails.
        if (from) setFiles(l => l.filter(x => x !== from))
      }
      close()
    } catch (err) { setError((err as Error).message) } finally {
      if (said.length) useUi.getState().toast({ text: `Imported ${said.join(', and ')}` })
      setBusy(false)
    }
  }
  const one = found.length === 1 ? found[0].kind : null
  const go = one === 'request' ? 'Open the request' : one === 'address' ? 'Read the file' : requests ? `Import ${plural(requests, 'request')}` : 'Import'
  const notes = [...(again.length ? [`${again.join(' and ')} already here. This adds another.`] : []), ...(trees.some(hasScripts) ? ['Its scripts run when you send requests.'] : [])]
  return (
    <WindowForm size="l" title="Import" onSubmit={e => void submit(e)} onClose={close}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={files.length ? read.some(r => r.error) : !text.trim()}>{go}</Button></>}>
      <div className="api-import" data-over={over || undefined} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) }}>
        {files.length ? <ul className="api-files" aria-label="To import">{files.map((f, i) => <li key={i} data-bad={!!read[i].error || undefined}>{read[i].error ? <TriangleAlert size={15} aria-hidden="true" /> : <FileIcon size={15} aria-hidden="true" />}<span><span className="mono">{f.name}</span><span className="muted">{read[i].found ? sayFound(read[i].found!) : read[i].error}</span></span><IconButton small label={`Take out ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}><X size={14} /></IconButton></li>)}</ul>
          : <TextArea className="code-edit" autoFocus autosize rows={5} maxRows={14} spellCheck={false} aria-label="What to import" invalid={!!error} placeholder={'Paste or drop Postman, OpenAPI, .env or cURL'} value={text} onChange={e => { setText(e.target.value); setError('') }} />}
        {error ? <p className="field-error" role="alert">{error}</p> : !files.length && typed?.found && <p className="api-found" role="status"><CircleCheck size={15} aria-hidden="true" /><span>{sayFound(typed.found)}</span></p>}
        {notes.map(n => <p key={n} className="field-hint">{n}</p>)}
        <div className="api-import-row">
          <Button size="s" icon={<FileInput size={14} />} onClick={() => file.current?.click()}>{files.length ? 'Add files' : 'Choose files'}</Button>
          {isOn('projects') && (!found.length || found.some(f => f.kind !== 'environment')) && <Select size="s" label="Project" value={projectId} allowEmpty="No project" options={projectOptions(projects)} onChange={setProjectId} />}
          <input ref={file} type="file" hidden multiple aria-label="Files to import" accept=".json,.yaml,.yml,.txt,.env,.local,.example" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
        </div>
      </div>
    </WindowForm>
  )
}
