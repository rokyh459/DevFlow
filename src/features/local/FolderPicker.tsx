import React, { useEffect, useState } from 'react'
import { ChevronRight, CornerLeftUp, Folder, FolderGit2, FolderOpen } from 'lucide-react'
import { folderName, linkFolder, local, type Browsed } from '../../core/local/client'
import type { Project } from '../../core/model/schemas'
import { useUi } from '../../app/state'
import { Button, EmptyState, Field, IconButton, Input, WindowForm, openWindow } from '../../ui'

/** Where the person chose from last: projects usually sit side by side. */
const LAST = 'devflow:local-last'

/** Chooses a project's folder. A browser's own picker never says where a folder is, so the folders are listed here. */
export const openFolderPicker = (project: Pick<Project, 'id' | 'name'>, from?: string | null) =>
  openWindow(close => <FolderPicker project={project} from={from} close={close} />, { id: `folder:${project.id}`, icon: <FolderOpen size={16} /> })

function FolderPicker({ project, from, close }: { project: Pick<Project, 'id' | 'name'>; from?: string | null; close: () => void }) {
  const [seen, setSeen] = useState<Browsed>(), [text, setText] = useState(from ?? ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async (path?: string) => {
    try { const r = await local.browse(path); setSeen(r); setText(r.path); setError('') } catch (e) { setError((e as Error).message); return false }
    return true
  }
  useEffect(() => { void (async () => { const start = from ?? localStorage.getItem(LAST) ?? undefined; if (!await go(start) && start) await go() })() }, [])
  const typed = !!seen && text.trim() !== seen.path
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const { folder } = await linkFolder(project.id, text)
      if (seen?.parent) localStorage.setItem(LAST, seen.path === folder ? seen.parent : seen.path)
      useUi.getState().toast({ text: `${project.name} is linked to ${folderName(folder)}` })
      close()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <WindowForm title={`Folder of ${project.name}`} description="Open the project’s own folder, then link it. It doesn’t need git or a GitHub repo." onClose={close} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={!text.trim()}>{text.trim() ? `Link ${folderName(text.trim())}` : 'Link folder'}</Button></>}>
      <Field label="Folder" error={error || undefined}>
        <Input className="mono" value={text} spellCheck={false} autoComplete="off" onChange={e => { setText(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter' && typed) { e.preventDefault(); void go(text) } }}
          trailing={typed ? <Button size="s" variant="quiet" onClick={() => void go(text)}>Open</Button> : seen?.parent && <IconButton small label="Up one folder" onClick={() => void go(seen.parent!)}><CornerLeftUp size={14} /></IconButton>} />
      </Field>
      {seen && (seen.folders.length ? <ul className="folder-list edge-y" aria-label={`Folders in ${folderName(seen.path)}`}>{seen.folders.map(f => (
        <li key={f.path}><button type="button" onClick={() => void go(f.path)}>{f.git ? <FolderGit2 size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}<span>{f.name}</span>{f.git && <span className="faint">git</span>}<ChevronRight size={14} aria-hidden="true" /></button></li>))}</ul>
        : <EmptyState compact art="projects" title="No folders in here">Link this one, or go up.</EmptyState>)}
    </WindowForm>
  )
}
