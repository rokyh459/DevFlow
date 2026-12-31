import React, { useMemo, useState } from 'react'
import { ChevronRight, Folder as FolderIcon, FolderInput, FolderPlus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import type { Doc, Folder, Note, Project } from '@devflow/core/model/schemas'
import { act, useRecords } from '../data/hooks'
import { confirmAction, openForm } from '../forms/FormDialog'
import { href, setParam, useRoute } from '../routing/router'
import { IconButton, Menu, type MenuEntry } from '@devflow/ui'
import { downloadFolder } from '../downloads/downloads'
import { downloadItem, pickedFormat, zipFormats } from '../downloads/formats'
import { plural } from '../data/format'
import './folders.css'

/**
 * A project's folders: one tree for its notes and its docs. The Notes and Docs tabs each list what is in the folder that
 * is open (`?folder=<id>`, kept when you switch between them), with the folders inside it first.
 */
export interface FolderView {
  /** The project's folders that aren't in Trash. */
  all: Folder[]
  /** The folder that is open; null at the top of the project. */
  current: Folder | null
  /** From the top down to the open folder, without the top. */
  path: Folder[]
  /** The folders right inside the open one, in their order. */
  inside: Folder[]
  /** Where a note or doc shows: its folder, or the top when it has none or that folder is gone. */
  placeOf: (item: { folderId?: string | null }) => string | null
}

export function useFolders(projectId: string | null): FolderView | undefined {
  const folders = useRecords('folder', f => f.projectId === projectId && !f.deletedAt, [projectId])
  const wanted = useRoute().params.get('folder')
  return useMemo(() => {
    if (!folders) return undefined
    const byId = new Map(folders.map(f => [f.id, f]))
    const current = (wanted && byId.get(wanted)) || null
    const path: Folder[] = []
    for (let f = current; f && !path.includes(f); f = f.parentId ? byId.get(f.parentId) ?? null : null) path.unshift(f)
    // A folder whose parent went to Trash on its own shows at the top, as notes and docs do.
    const parentOf = (f: Folder) => (f.parentId && byId.has(f.parentId) ? f.parentId : null)
    const inside = folders.filter(f => parentOf(f) === (current?.id ?? null)).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    return { all: folders, current, path, inside, placeOf: item => (item.folderId && byId.has(item.folderId) ? item.folderId : null) }
  }, [folders, wanted])
}

/** Every folder of the project as “Parent / Child”, for choosing where something goes. `skip` leaves out a folder and what is below it. */
export function folderOptions(all: Folder[], skip?: string) {
  const byId = new Map(all.map(f => [f.id, f]))
  const pathOf = (f: Folder): Folder[] => { const out: Folder[] = []; for (let x: Folder | undefined = f; x && !out.includes(x); x = x.parentId ? byId.get(x.parentId) : undefined) out.unshift(x); return out }
  return all.map(f => ({ f, path: pathOf(f) }))
    .filter(({ path }) => !skip || !path.some(p => p.id === skip))
    .map(({ f, path }) => ({ value: f.id, label: path.map(p => p.name).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export const TOP = 'top'

export const newFolder = (project: Project, parent: Folder | null) => openForm({
  title: parent ? `New folder in ${parent.name}` : 'New folder', submitLabel: 'Create folder',
  fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'Design, Research, Meetings…' }],
  onSubmit: async ({ name }) => { await act('folder.create', { projectId: project.id, parentId: parent?.id ?? null, name }, { quiet: true, throws: true }) },
})

const renameFolder = (folder: Folder) => openForm({
  title: 'Rename folder', submitLabel: 'Rename', fields: [{ key: 'name', label: 'Name', required: true, initial: folder.name }],
  onSubmit: async ({ name }) => { if (name !== folder.name) await act('folder.update', { id: folder.id, name }, { quiet: true, throws: true }) },
})

/**
 * Put a note, a doc or a folder in another folder of the same project, or at its top. `always`: move it even into the folder
 * it is in already (a file shown in a text, which a move lists there).
 */
export function moveToFolder(what: { type: 'note' | 'doc' | 'folder'; id: string; title: string; folderId: string | null; always?: boolean }, project: Project, all: Folder[]) {
  const options = [{ value: TOP, label: `${project.name} (top)`, icon: <FolderIcon size={14} /> }, ...folderOptions(all, what.type === 'folder' ? what.id : undefined)]
  openForm({
    title: `Move “${what.title}”`, submitLabel: 'Move',
    fields: [{ key: 'to', label: 'Into', type: 'select', required: true, initial: what.folderId ?? TOP, options }],
    onSubmit: async ({ to }) => {
      const target = to === TOP ? null : to
      if (target === what.folderId && !what.always) return
      await act(`${what.type}.update`, { id: what.id, [what.type === 'folder' ? 'parentId' : 'folderId']: target }, { throws: true })
    },
  })
}

/** The way back up: the tab's name, then each folder down to the open one. Shown only inside a folder. */
export function FolderPath({ view, root }: { view: FolderView; root: string }) {
  const route = useRoute()
  if (!view.current) return null
  const at = (id: string | null) => href(route.path.join('/'), { folder: id })
  return (
    <nav className="folder-path" aria-label="Folder">
      <ol>
        <li><PathLink folderId={null} href={at(null)}>{root}</PathLink></li>
        {view.path.map((f, i) => (
          <li key={f.id}>
            <ChevronRight size={13} aria-hidden className="faint" />
            {i === view.path.length - 1 ? <span aria-current="page">{f.name}</span> : <PathLink folderId={f.id} href={at(f.id)}>{f.name}</PathLink>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** What a row of the docs or notes list carries when it is dragged onto a folder. */
export const DRAG_DOC = 'text/devflow-doc', DRAG_NOTE = 'text/devflow-note'

/** A folder (or the top, null) that docs and notes can be dropped on, to move them into it. */
function useFolderDrop(folderId: string | null) {
  const [over, setOver] = useState(false)
  const carries = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG_DOC) || e.dataTransfer.types.includes(DRAG_NOTE)
  return {
    'data-drop-over': over || undefined,
    onDragOver: (e: React.DragEvent) => { if (!carries(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setOver(true) },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as Element).contains(e.relatedTarget as globalThis.Node | null)) setOver(false) },
    onDrop: (e: React.DragEvent) => {
      if (!carries(e)) return
      e.preventDefault(); e.stopPropagation(); setOver(false)
      const doc = e.dataTransfer.getData(DRAG_DOC), note = e.dataTransfer.getData(DRAG_NOTE)
      if (doc) void act('doc.update', { id: doc, folderId })
      if (note) void act('note.update', { id: note, folderId })
    },
  }
}

function PathLink({ folderId, href: to, children }: { folderId: string | null; href: string; children: React.ReactNode }) {
  return <a href={to} {...useFolderDrop(folderId)}>{children}</a>
}

/** What a module adds to a folder: under its name, and in its menu. `run` says whether the choice was its own. */
export interface FolderMore { note?: React.ReactNode; items: MenuEntry[]; run(value: string): boolean }

function FolderTile({ folder: f, meta, project, all, more }: { folder: Folder; meta: string; project: Project; all: Folder[]; more?: FolderMore }) {
  return (
    <li className="item-card folder-tile" {...useFolderDrop(f.id)}>
      <button type="button" className="row-open" aria-label={`Open ${f.name}`} onClick={() => setParam('folder', f.id)} />
      <span className="dt-card-tile amber" aria-hidden><FolderIcon size={16} /></span>
      <span className="folder-tile-text">
        <span className="folder-tile-name" title={f.name}>{f.name}</span>
        <span className="folder-tile-meta">{meta}{more?.note && <> · {more.note}</>}</span>
      </span>
      <FolderMenu folder={f} project={project} all={all} more={more} />
    </li>
  )
}

/** The folders inside the open one, before its notes or docs. Each says how much of this tab is in it, all the way down. */
export function FolderGrid({ view, project, items, noun, moreOf }: {
  view: FolderView; project: Project; items: (Note | Doc)[]; noun: readonly [string, string]; moreOf?: (folder: Folder) => FolderMore | undefined
}) {
  const counts = useMemo(() => {
    const parent = new Map(view.all.map(f => [f.id, f.parentId]))
    const out = new Map<string, number>()
    for (const item of items) {
      const seen = new Set<string>()
      for (let id = view.placeOf(item); id && !seen.has(id); id = parent.get(id) ?? null) { seen.add(id); out.set(id, (out.get(id) ?? 0) + 1) }
    }
    return out
  }, [view, items])
  if (!view.inside.length) return null
  return (
    <ul className="folder-grid" aria-label="Folders">
      {view.inside.map(f => {
        const n = counts.get(f.id) ?? 0
        const sub = view.all.filter(x => x.parentId === f.id).length
        const meta = [n ? plural(n, noun[0], noun[1]) : `No ${noun[1]}`, sub && plural(sub, 'folder')].filter(Boolean).join(' · ')
        return <FolderTile key={f.id} folder={f} meta={meta} project={project} all={view.all} more={moreOf?.(f)} />
      })}
    </ul>
  )
}

function FolderMenu({ folder, project, all, more }: { folder: Folder; project: Project; all: Folder[]; more?: FolderMore }) {
  return (
    <Menu label={`More for ${folder.name}`} placement="bottom-end" items={[
      { value: 'rename', label: 'Rename…', icon: <Pencil size={14} /> },
      { value: 'move', label: 'Move to…', icon: <FolderInput size={14} /> },
      { value: 'sub', label: 'New folder inside…', icon: <FolderPlus size={14} /> },
      ...(more?.items ?? []),
      downloadItem(zipFormats()),
      'divider',
      { value: 'trash', label: 'Move to Trash…', icon: <Trash2 size={14} />, danger: true },
    ]} onPick={v => more?.run(v) ? undefined
      : pickedFormat(v) !== null ? void downloadFolder(folder, pickedFormat(v)!) : v === 'rename' ? renameFolder(folder) : v === 'sub' ? newFolder(project, folder)
      : v === 'move' ? moveToFolder({ type: 'folder', id: folder.id, title: folder.name, folderId: folder.parentId }, project, all)
        : confirmAction(`Move “${folder.name}” to Trash?`, 'Everything in it goes to Trash.', 'Move to Trash', () => act('folder.delete', { id: folder.id }))}
      trigger={p => <IconButton small label={`More for ${folder.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
  )
}

/** The “New folder” switch of an add line, beside its other options. */
export function NewFolderButton({ project, view }: { project: Project; view: FolderView }) {
  return <button type="button" className="option-toggle" onClick={() => newFolder(project, view.current)}><FolderPlus size={13} />New folder</button>
}

/** The menu item that moves a note or doc, when it is in a project that has folders. */
export const moveItem = { value: 'folder', label: 'Move to folder…', icon: <FolderInput size={14} /> }
