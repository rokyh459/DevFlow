import { isOn } from '@devflow/core/modules/flags'
import React, { useState } from 'react'
import { Folder, Webhook } from 'lucide-react'
import { changeApi, variablesOf } from '@devflow/core/api/client'
import { foldersOf, hideFolderSecrets, type RequestDraft } from '@devflow/core/api/request'
import type { Collection, Project } from '@devflow/core/model/schemas'
import { plural } from '@devflow/kit/data/format'
import { act, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { projectOptions } from '@devflow/kit/forms/options'
import { useUi } from '@devflow/kit/data/state'
import { Button, Field, Input, Segmented, Select, TextArea, WindowForm, openWindow } from '@devflow/ui'
import { Scripts } from '../Scripts'
import { AuthForm } from '../Auth'
import { ToolSlot, VarRows, VarsProvider } from '../fields'
import { moveTo } from '../Sidebar'
import { useApiSettings } from '../state'
import { inOrder, pathOf } from '../tree'

const NEW = '+'
const placeOptions = (folders: Collection[], projects: Project[]) => inOrder(folders).map(f => ({ value: f.id, label: pathOf(f, folders), description: projects.find(p => p.id === f.projectId)?.name })).sort((a, b) => a.label.localeCompare(b.label))
export const openSaveRequest = (draft: RequestDraft, title: string, onSave: (d: RequestDraft) => Promise<boolean>) =>
  openWindow(close => <SaveRequest draft={draft} title={title} onSave={onSave} close={close} />, { icon: <Webhook size={16} /> })
/** What a request is called until somebody says otherwise: the end of its address. */
const nameFor = (d: RequestDraft) => d.title || d.url.split(/[?#]/)[0].replace(/^[a-z]+:\/\//i, '').replace(/^[^/]*\/(?=.)/, '').replace(/\/+$/, '').slice(0, 200)
function SaveRequest({ draft, title, onSave, close }: { draft: RequestDraft; title: string; onSave: (d: RequestDraft) => Promise<boolean>; close: () => void }) {
  const projects = useProjects() ?? [], folders = useRecords('collection') ?? [], [v, setV] = useState({ title: nameFor(draft), projectId: draft.projectId, collectionId: draft.collectionId }), [fresh, setFresh] = useState(''), [busy, setBusy] = useState(false)
  const inside = folders.find(f => f.id === v.collectionId), making = v.collectionId === NEW
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try {
      let { collectionId } = v
      if (making) { const made = await act('collection.create', { title: fresh.trim(), projectId: v.projectId }, { quiet: true }); if (!made) return; collectionId = made.id }
      // In a folder that signs in for all, a new request does as they do.
      const auth = collectionId && !draft.collectionId && draft.auth.kind === 'none' ? { ...draft.auth, kind: 'inherit' as const } : draft.auth
      if (await onSave({ ...draft, auth, title: v.title, collectionId, projectId: inside ? inside.projectId : v.projectId, group: '' })) close()
    } finally { setBusy(false) }
  }
  return (
    <WindowForm title={title} onSubmit={submit} onClose={close} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim() || (making && !fresh.trim())}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Name" required><Input autoFocus value={v.title} onFocus={e => e.target.select()} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Collection"><Select label="Collection" value={v.collectionId} allowEmpty="None" options={[...placeOptions(folders, projects), { value: NEW, label: 'New collection…', divided: true }]} onChange={collectionId => setV({ ...v, collectionId })} /></Field>
        {making && <Field label="Name of the collection" required><Input autoFocus value={fresh} onChange={e => setFresh(e.target.value)} /></Field>}
        {isOn('projects') && !inside && (draft.title || !draft.projectId) && <Field label="Project"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => setV({ ...v, projectId })} /></Field>}
      </div>
    </WindowForm>
  )
}

/* ── A collection or a folder in one ── */

export const openFolder = (folder: Collection | null, at: { projectId: string | null; parentId: string | null }) => openWindow(close => <FolderForm folder={folder} at={at} close={close} />, { ...(folder ? { id: `api-folder-${folder.id}` } : {}), icon: <Folder size={16} /> })
type FolderPart = 'about' | 'auth' | 'vars' | 'scripts'
function FolderForm({ folder, at, close }: { folder: Collection | null; at: { projectId: string | null; parentId: string | null }; close: () => void }) {
  const projects = useProjects() ?? [], folders = useRecords('collection') ?? [], requests = useRecords('request') ?? [], { data: settings } = useApiSettings(true), [part, setPart] = useState<FolderPart>('about'), [busy, setBusy] = useState(false), [slot, setSlot] = useState<HTMLElement | null>(null)
  const [v, setV] = useState(() => ({ title: folder?.title ?? '', about: folder?.about ?? '', auth: folder?.auth ?? { kind: 'inherit' as const, user: '', secret: '' }, vars: folder?.vars ?? [], pre: folder?.pre ?? '', post: folder?.post ?? '', projectId: at.projectId }))
  const above = foldersOf(at.parentId, folders), word = at.parentId ? 'folder' : 'collection', set = (p: Partial<typeof v>) => setV(s => ({ ...s, ...p }))
  const vars = settings ? variablesOf(settings, [{ id: folder?.id ?? '', vars: v.vars }, ...above]) : []
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try {
      const { folder: safe, secrets } = hideFolderSecrets({ ...v, vars: v.vars.map(x => ({ name: x.name.trim(), value: x.value })).filter(x => x.name) }, vars)
      if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
      const done = await act(folder ? 'collection.update' : 'collection.create', { ...(folder ? { id: folder.id } : { parentId: at.parentId }), ...safe }, { quiet: true })
      if (!done) return
      // A value a script gave it would hide the one that was just written.
      if (folder) await changeApi(s => ({ ...s, folders: { ...s.folders, [folder.id]: (s.folders?.[folder.id] ?? []).filter(x => safe.vars.find(y => y.name === x.name)?.value === folder.vars.find(y => y.name === x.name)?.value) } }))
      if (folder && v.projectId !== folder.projectId) await moveTo(folder.id, v.projectId, folders, requests)
      if (secrets.length) useUi.getState().toast({ text: `Saved. ${plural(secrets.length, 'secret')} kept on this computer only` })
      close()
    } finally { setBusy(false) }
  }
  const dot = (on: boolean) => on && <span className="api-dot" role="img" aria-label="Set" />
  return (
    <WindowForm size="l" title={folder ? `Edit ${word}` : `New ${word}`} name={v.title || undefined} onSubmit={submit} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim()}>Save</Button></>}>
      <VarsProvider value={vars}><div className="form-grid">
        <Field label="Name" required><Input autoFocus value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        <div className="api-parts"><Segmented<FolderPart> size="s" label={`Part of the ${word}`} value={part} onChange={setPart} options={[{ value: 'about', label: 'About' }, { value: 'auth', label: <>Auth {dot(!['inherit', 'none'].includes(v.auth.kind))}</> }, { value: 'vars', label: <>Variables {v.vars.length > 0 && <span className="count">{v.vars.length}</span>}</> }, { value: 'scripts', label: <>Scripts {dot(!!(v.pre.trim() || v.post.trim()))}</> }]} /><div ref={setSlot} className="api-parts-tools" /></div>
        <ToolSlot value={slot}>
        {part === 'about' ? <>
          <Field label="About"><TextArea autosize rows={3} value={v.about} onChange={e => set({ about: e.target.value })} /></Field>
          {isOn('projects') && !at.parentId && <Field label="Project"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>}
        </> : part === 'auth' ? <AuthForm auth={v.auth} onChange={auth => set({ auth })} inherit from={above.find(f => f.auth.kind !== 'inherit')} vars={vars} settings={settings} />
          : part === 'vars' ? <VarRows list={v.vars} onChange={vars => set({ vars: vars.map(x => ({ name: x.name, value: x.value })) })} />
          : <Scripts pre={v.pre} post={v.post} onChange={set} above={[...above].reverse()} />}
        </ToolSlot>
      </div></VarsProvider>
    </WindowForm>
  )
}
