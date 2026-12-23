import React, { useEffect, useRef, useState } from 'react'
import { ChevronRight, CornerLeftUp, Folder, FolderGit2, FolderOpen } from 'lucide-react'
import { folderName, linkFolder, local, type Browsed } from '../../core/local/client'
import { findFolders, readPath } from '../../core/local/find'
import type { Project } from '../../core/model/schemas'
import { useUi } from '../../app/state'
import { Button, EmptyState, Field, Highlight, IconButton, Input, WindowForm, openWindow } from '../../ui'

/** Where the person chose from last: projects usually sit side by side. */
const LAST = 'devflow:local-last'

/** Chooses a project's folder. A browser's own picker never says where a folder is, so the folders are listed here. */
export const openFolderPicker = (project: Pick<Project, 'id' | 'name'>, from?: string | null) =>
  openWindow(close => <FolderPicker project={project} from={from} close={close} />, { id: `folder:${project.id}`, icon: <FolderOpen size={16} /> })

function FolderPicker({ project, from, close }: { project: Pick<Project, 'id' | 'name'>; from?: string | null; close: () => void }) {
  // `at` is the listed folder as it was written: ~ and links have another name in `seen`.
  const [seen, setSeen] = useState<Browsed>(), [at, setAt] = useState(''), [text, setText] = useState(from ?? ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const list = useRef<HTMLUListElement>(null), input = useRef<HTMLInputElement>(null), asked = useRef(0)
  /** Opens a folder. `typing`: only lists it, and leaves what is being written alone. */
  const go = async (path?: string, typing?: string) => {
    const mine = ++asked.current
    try {
      const r = await local.browse(path)
      if (mine !== asked.current) return true
      setSeen(r); setAt(typing ?? r.path); setError('')
      if (typing === undefined) setText(r.path)
    } catch (e) { if (mine === asked.current) setError((e as Error).message); return false }
    return true
  }
  useEffect(() => { void (async () => { const start = from ?? localStorage.getItem(LAST) ?? undefined; if (!await go(start) && start) await go() })() }, [])
  const { dir, find } = readPath(text, at), here = dir === at
  // Written on into another folder, or back out of this one: that one is listed.
  useEffect(() => {
    if (!seen || here) return
    const wait = setTimeout(() => void go(dir, dir), 150)
    return () => clearTimeout(wait)
  }, [dir, here, !!seen]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = seen ? here ? findFolders(seen.folders, find) : seen.folders : []
  useEffect(() => { list.current?.scrollTo(0, 0) }, [find, at])
  const typed = !!seen && !!text.trim() && text.trim() !== seen.path
  /** The folder that is written out whole. Half a name is only a search. */
  const chosen = !seen || !text.trim() ? null : !here ? null : !find ? seen.path : seen.folders.find(f => f.name === find)?.path ?? null
  // One that isn't listed (a hidden one) opens by its whole name.
  const openTyped = () => {
    if (!seen || !here || !find) return void go(text)
    const slash = seen.path.includes('\\') ? '\\' : '/'
    void go(shown[0]?.path ?? `${seen.path.endsWith(slash) ? seen.path : seen.path + slash}${find}`)
  }
  const pick = (path: string) => { void go(path); input.current?.focus() }
  /** Down from the box into the list, along it, and back up. */
  const step = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const rows = [...list.current?.querySelectorAll('button') ?? []], next = rows.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)
    if (next < -1) return
    e.preventDefault()
    if (next < 0) input.current?.focus(); else rows[next]?.focus()
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chosen) return
    setBusy(true)
    try {
      const { folder } = await linkFolder(project.id, chosen)
      if (seen?.parent) localStorage.setItem(LAST, seen.path === folder ? seen.parent : seen.path)
      useUi.getState().toast({ text: `${project.name} is linked to ${folderName(folder)}` })
      close()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <WindowForm title={`Folder of ${project.name}`} description="Find the project’s own folder, open it, then link it. It doesn’t need git or a GitHub repo." onClose={close} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={!chosen}>{chosen ? `Link ${folderName(chosen)}` : 'Link folder'}</Button></>}>
      <Field label="Folder" error={error || undefined}>
        <Input ref={input} className="mono" value={text} placeholder="Type a name or a path" spellCheck={false} autoComplete="off" onChange={e => { setText(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter' && typed) { e.preventDefault(); openTyped() } else step(e) }}
          trailing={typed ? <Button size="s" variant="quiet" onClick={openTyped}>Open</Button> : seen?.parent && <IconButton small label="Up one folder" onClick={() => void go(seen.parent!)}><CornerLeftUp size={14} /></IconButton>} />
      </Field>
      {seen && <div className="folder-found">{shown.length ? <ul ref={list} className="folder-list edge-y" aria-label={`Folders in ${folderName(seen.path)}`} onKeyDown={step}>{shown.map((f, i) => (
        <li key={f.path}><button type="button" data-first={(here && !!find && !i) || undefined} onClick={() => pick(f.path)}>{f.git ? <FolderGit2 size={16} aria-hidden="true" /> : <Folder size={16} aria-hidden="true" />}<span><Highlight text={f.name} query={here ? find : ''} /></span>{f.git && <span className="faint">git</span>}<ChevronRight size={14} aria-hidden="true" /></button></li>))}</ul>
        : find && seen.folders.length ? <EmptyState compact art="projects" title={`No folder here matches “${find}”`}>Hidden folders aren’t listed. Write the whole name and press Open.</EmptyState>
          : <EmptyState compact art="projects" title="No folders in here">Link this one, or go up.</EmptyState>}</div>}
    </WindowForm>
  )
}
