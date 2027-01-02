import React, { useEffect, useRef, useState } from 'react'
import { CornerLeftUp } from 'lucide-react'
import { folderName, type Browsed } from '@devflow/core/local/client'
import { findFolders, readPath } from '@devflow/core/local/find'
import { choose, type Pick } from '@devflow/core/local/pick'
import { Button, EmptyState, Field, IconButton, Input, WindowForm } from '@devflow/ui'
import { plural } from '../data/format'
import { Chosen, TickAll } from './pathPicker/Chosen'
import { Rows, type PathRow } from './pathPicker/Rows'
import './computer.css'

/** Where the person chose from last: projects usually sit side by side. */
const LAST = 'devflow:local-last'

type Seen = Browsed & { files?: { name: string; path: string }[] }

/**
 * Chooses a folder of this computer, or a file. A browser's own picker never says where something is, so they are listed
 * here, by the helper. `many`: several can be ticked, from folder after folder.
 */
export function PathPicker({ title, what, verb, many, from, browse, onChoose, close }: {
  title: string; /** 'any': a file or a folder. */ what: 'folder' | 'file' | 'any'; /** On the button, before the name: “Link”. */ verb: string; many?: boolean
  from?: string | null; browse: (path?: string) => Promise<Seen>; onChoose: (paths: string[]) => Promise<unknown>; close: () => void
}) {
  // `at` is the listed folder as it was written: ~ and links have another name in `seen`.
  const [seen, setSeen] = useState<Seen>(), [at, setAt] = useState(''), [text, setText] = useState(from ?? ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [picks, setPicks] = useState<Pick[]>([])
  const list = useRef<HTMLUListElement>(null), input = useRef<HTMLInputElement>(null), asked = useRef(0), written = useRef(text)
  written.current = text
  /** Opens a folder. `typing`: only lists it, and leaves what is being written alone. */
  const go = async (path?: string, typing?: string) => {
    const mine = ++asked.current, before = written.current
    try {
      const r = await browse(path)
      if (mine !== asked.current) return true
      setSeen(r); setAt(typing ?? r.path)
      // Listing along with what is typed says nothing about what couldn't be opened.
      if (typing === undefined) setError('')
      // What was typed while it was being listed stays.
      if (typing === undefined && written.current === before) setText(r.path)
    } catch (e) { if (mine === asked.current) setError((e as Error).message); return false }
    return true
  }
  /** What the person opened, until it is listed: what they typed on the way there doesn't take its place. */
  const opening = useRef<Promise<boolean> | null>(null)
  const open = (path: string) => {
    const mine = go(path).finally(() => { if (opening.current === mine) opening.current = null })
    opening.current = mine
    return mine
  }
  useEffect(() => { void (async () => { const start = from ?? localStorage.getItem(LAST) ?? undefined; if (!await go(start) && start) await go() })() }, [])
  const { dir, find } = readPath(text, at), here = dir === at
  // Written on into another folder, or back out of this one: that one is listed.
  useEffect(() => {
    if (!seen || here) return
    let live = true
    const wait = setTimeout(async () => { if (!(opening.current && await opening.current) && live) void go(dir, dir) }, 150)
    return () => { live = false; clearTimeout(wait) }
  }, [dir, here, !!seen]) // eslint-disable-line react-hooks/exhaustive-deps
  const folders = seen ? here ? findFolders(seen.folders, find) : seen.folders : [], files = seen?.files ? here ? findFolders(seen.files, find) : seen.files : []
  const rows: PathRow[] = [...folders.map(f => ({ ...f, folder: true })), ...files.map(f => ({ ...f, git: false, folder: false }))]
  useEffect(() => { list.current?.scrollTo(0, 0) }, [find, at])
  const typed = !!seen && !!text.trim() && text.trim() !== seen.path
  /** What is written out whole. Half a name is only a search. */
  const named = !seen || !text.trim() || !here ? null : seen.files?.find(f => f.name === find)?.path ?? null
  const chosen = named ?? (what === 'file' || !seen || !text.trim() || !here ? null : !find ? seen.path : seen.folders.find(f => f.name === find)?.path ?? null)
  // One that isn't listed (a hidden one) opens by its whole name.
  const openTyped = () => {
    if (!seen || !here || !find) return void open(text)
    const slash = seen.path.includes('\\') ? '\\' : '/'
    void open(folders[0]?.path ?? `${seen.path.endsWith(slash) ? seen.path : seen.path + slash}${find}`)
  }
  /** Enter before anything is listed yet: that folder, or the one this file is in. */
  const openEarly = async () => { const { dir } = readPath(text, ''); if (!await open(text.trim()) && dir) await go(dir, dir) }
  const pick = (row: PathRow) => {
    if (!row.folder) { setText(row.path); setError('') } else void open(row.path)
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
  const tickable = what === 'file' ? rows.filter(r => !r.folder) : rows
  const paths = picks.length ? picks.map(p => p.path) : chosen ? [chosen] : []
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    // One more, written out beside those that are ticked.
    if (picks.length && named) { setPicks(choose(picks, [{ path: named, name: folderName(named), folder: false }], true)); setText(seen!.path); return }
    if (!paths.length) return
    setBusy(true)
    try {
      await onChoose(paths)
      if (seen?.parent) localStorage.setItem(LAST, paths.includes(seen.path) ? seen.parent : seen.path)
      close()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const kinds = what === 'folder' ? 'folder' : what === 'file' ? 'file' : 'file or folder', none = `No ${kinds} here matches “${find}”`
  const some = !many ? kinds : what === 'file' ? 'files' : 'files or folders'
  const these = paths.length > 1 ? counted(picks) : paths.length ? folderName(paths[0]) : some
  const footer = <>
    <Button variant="ghost" onClick={close}>Cancel</Button>
    <Button variant="primary" type="submit" loading={busy} disabled={!paths.length}>{verb} {these}</Button>
  </>
  const [empty, instead] = what === 'folder' ? ['No folders in here', `${verb} this one, or go up.`] : ['Nothing in here', 'Go up, or type another path.']
  return (
    <WindowForm title={title} onClose={close} onSubmit={submit} footer={footer} size={many ? 'l' : 'm'} fill>
      <Field label={what === 'folder' ? 'Folder' : what === 'file' ? 'File' : 'File or folder'} error={error || undefined}>
        <Input ref={input} className="mono" value={text} placeholder="Type a name or a path" spellCheck={false} autoComplete="off" onChange={e => { setText(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter' && !seen && text.trim()) { e.preventDefault(); void openEarly() } else if (e.key === 'Enter' && typed && !named) { e.preventDefault(); openTyped() } else step(e) }}
          trailing={typed && !named ? <Button size="s" variant="quiet" onClick={openTyped}>Open</Button>
            : seen?.parent && <IconButton small label="Up one folder" onClick={() => void open(seen.parent!)}><CornerLeftUp size={14} /></IconButton>} />
      </Field>
      {seen && <div className="folder-found" data-many={many || undefined}>
        {many && <TickAll rows={tickable} picks={picks} onPicks={setPicks} />}
        {rows.length ? <Rows list={list} rows={rows} label={`${what === 'folder' ? 'Folders' : 'Files and folders'} in ${folderName(seen.path)}`}
          find={here ? find : ''} first={here && !!find} chosen={named}
          picks={picks} onPicks={many ? setPicks : undefined} filesOnly={what === 'file'} onOpen={pick} onStep={step} />
          : find && (seen.folders.length || seen.files?.length) ? <EmptyState compact art="projects" title={none}>Hidden ones aren’t listed. Type the path instead.</EmptyState>
            : <EmptyState compact art="projects" title={empty}>{instead}</EmptyState>}
        {many && <Chosen picks={picks} onPicks={setPicks} />}
      </div>}
    </WindowForm>
  )
}

/** “2 files and 1 folder”. */
const counted = (picks: Pick[]) => {
  const folders = picks.filter(p => p.folder).length, files = picks.length - folders
  return [files && plural(files, 'file'), folders && plural(folders, 'folder')].filter(Boolean).join(' and ')
}
