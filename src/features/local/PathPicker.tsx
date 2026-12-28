import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, CornerLeftUp, File, Folder, FolderGit2 } from 'lucide-react'
import { folderName, type Browsed } from '../../core/local/client'
import { findFolders, readPath } from '../../core/local/find'
import { Button, EmptyState, Field, Highlight, IconButton, Input, WindowForm } from '../../ui'
import './local.css'

/** Where the person chose from last: projects usually sit side by side. */
const LAST = 'devflow:local-last'

type Seen = Browsed & { files?: { name: string; path: string }[] }

/**
 * Chooses a folder of this computer, or a file. A browser's own picker never says where something is, so they are listed
 * here, by the helper.
 */
export function PathPicker({ title, what, verb, from, browse, onChoose, close }: {
  title: string; /** 'any': a file or a folder. */ what: 'folder' | 'file' | 'any'; /** On the button, before the name: “Link”. */ verb: string
  from?: string | null; browse: (path?: string) => Promise<Seen>; onChoose: (path: string) => Promise<unknown>; close: () => void
}) {
  // `at` is the listed folder as it was written: ~ and links have another name in `seen`.
  const [seen, setSeen] = useState<Seen>(), [at, setAt] = useState(''), [text, setText] = useState(from ?? ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const list = useRef<HTMLUListElement>(null), input = useRef<HTMLInputElement>(null), asked = useRef(0), written = useRef(text)
  written.current = text
  /** Opens a folder. `typing`: only lists it, and leaves what is being written alone. */
  const go = async (path?: string, typing?: string) => {
    const mine = ++asked.current, before = written.current
    try {
      const r = await browse(path)
      if (mine !== asked.current) return true
      setSeen(r); setAt(typing ?? r.path); setError('')
      // What was typed while it was being listed stays.
      if (typing === undefined && written.current === before) setText(r.path)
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
  const folders = seen ? here ? findFolders(seen.folders, find) : seen.folders : [], files = seen?.files ? here ? findFolders(seen.files, find) : seen.files : []
  const rows = [...folders.map(f => ({ ...f, file: false })), ...files.map(f => ({ ...f, git: false, file: true }))]
  useEffect(() => { list.current?.scrollTo(0, 0) }, [find, at])
  const typed = !!seen && !!text.trim() && text.trim() !== seen.path
  /** What is written out whole. Half a name is only a search. */
  const named = !seen || !text.trim() || !here ? null : seen.files?.find(f => f.name === find)?.path ?? null
  const chosen = named ?? (what === 'file' || !seen || !text.trim() || !here ? null : !find ? seen.path : seen.folders.find(f => f.name === find)?.path ?? null)
  // One that isn't listed (a hidden one) opens by its whole name.
  const openTyped = () => {
    if (!seen || !here || !find) return void go(text)
    const slash = seen.path.includes('\\') ? '\\' : '/'
    void go(folders[0]?.path ?? `${seen.path.endsWith(slash) ? seen.path : seen.path + slash}${find}`)
  }
  const pick = (row: { path: string; file: boolean }) => {
    if (row.file) { setText(row.path); setError('') } else void go(row.path)
    input.current?.focus()
  }
  /** Down from the box into the list, along it, and back up. */
  const step = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const buttons = [...list.current?.querySelectorAll('button') ?? []], next = buttons.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)
    if (next < -1) return
    e.preventDefault()
    if (next < 0) input.current?.focus(); else buttons[next]?.focus()
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chosen) return
    setBusy(true)
    try {
      await onChoose(chosen)
      if (seen?.parent) localStorage.setItem(LAST, seen.path === chosen ? seen.parent : seen.path)
      close()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const kinds = what === 'folder' ? 'folder' : what === 'file' ? 'file' : 'file or folder', none = `No ${kinds} here matches “${find}”`
  const footer = <>
    <Button variant="ghost" onClick={close}>Cancel</Button>
    <Button variant="primary" type="submit" loading={busy} disabled={!chosen}>{verb} {chosen ? folderName(chosen) : kinds}</Button>
  </>
  const [empty, instead] = what === 'folder' ? ['No folders in here', 'Link this one, or go up.'] : ['Nothing in here', 'Go up, or type another path.']
  return (
    <WindowForm title={title} onClose={close} onSubmit={submit} footer={footer}>
      <Field label={what === 'folder' ? 'Folder' : what === 'file' ? 'File' : 'File or folder'} error={error || undefined}>
        <Input ref={input} className="mono" value={text} placeholder="Type a name or a path" spellCheck={false} autoComplete="off" onChange={e => { setText(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter' && typed && !named) { e.preventDefault(); openTyped() } else step(e) }}
          trailing={typed && !named ? <Button size="s" variant="quiet" onClick={openTyped}>Open</Button>
            : seen?.parent && <IconButton small label="Up one folder" onClick={() => void go(seen.parent!)}><CornerLeftUp size={14} /></IconButton>} />
      </Field>
      {seen && <div className="folder-found">{rows.length ? (
        <ul ref={list} className="folder-list edge-y" aria-label={`${what === 'folder' ? 'Folders' : 'Files and folders'} in ${folderName(seen.path)}`} onKeyDown={step}>
          {rows.map((f, i) => <Row key={f.path} row={f} find={here ? find : ''} first={here && !!find && !i} chosen={f.path === named} onPick={() => pick(f)} />)}
        </ul>
      ) : find && (seen.folders.length || seen.files?.length) ? <EmptyState compact art="projects" title={none}>Hidden ones aren’t listed. Type the path instead.</EmptyState>
        : <EmptyState compact art="projects" title={empty}>{instead}</EmptyState>}</div>}
    </WindowForm>
  )
}

function Row({ row, find, first, chosen, onPick }: { row: { name: string; git: boolean; file: boolean }; find: string; first: boolean; chosen: boolean; onPick: () => void }) {
  const Icon = row.file ? File : row.git ? FolderGit2 : Folder
  return (
    <li><button type="button" data-first={first || undefined} aria-pressed={row.file ? chosen : undefined} onClick={onPick}>
      <Icon size={16} aria-hidden="true" /><span><Highlight text={row.name} query={find} /></span>
      {row.git && <span className="faint">git</span>}{!row.file ? <ChevronRight size={14} aria-hidden="true" /> : chosen && <Check size={14} aria-hidden="true" />}
    </button></li>
  )
}
