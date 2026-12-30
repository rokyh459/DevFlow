import React, { useState } from 'react'
import { ChevronRight, Copy, Download, FilePlus2, Folder, FolderPlus, MoreHorizontal, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { blankRequest, draftOf, type RequestDraft } from '@devflow/core/api/request'
import { toPostman } from '@devflow/core/api/postman'
import type { ApiRequest, Collection } from '@devflow/core/model/schemas'
import { download } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { setParam } from '@devflow/kit/routing/router'
import { EmptyState, Button, IconButton, Menu, SearchField, type MenuEntry } from '@devflow/ui'
import { startRequest } from './start'
import { openFolder, openRunner, openSaveRequest } from './windows'
import { childrenOf, createTree, draftOfFolder, foldersIn } from './tree'

export const Method = ({ method, url = '' }: { method: string; url?: string }) => { const ws = /^wss?:/i.test(url); return <span className="api-method" data-method={ws ? 'WS' : method}>{ws ? 'WS' : method === 'DELETE' ? 'DEL' : method === 'OPTIONS' ? 'OPT' : method}</span> }

const CLOSED = 'devflow_api_closed'
const readClosed = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(CLOSED) ?? '[]')) } catch { return new Set<string>() } }
type Dragged = { kind: 'folder' | 'request'; id: string }

export function Sidebar({ folders, requests, open, drafts, projectId, onNew, nameOf }: { onNew: () => void; folders: Collection[]; requests: ApiRequest[]; open: string | null; drafts: Record<string, RequestDraft>; projectId: string | null; nameOf: (projectId: string | null) => string }) {
  const [text, setText] = useState(''), [closed, setClosed] = useState(readClosed), [drag, setDrag] = useState<Dragged | null>(null), [over, setOver] = useState<string | null>(null)
  const words = text.trim().toLowerCase()
  const toggle = (id: string, shut = !closed.has(id)) => { const next = new Set(closed); if (shut) next.add(id); else next.delete(id); setClosed(next); localStorage.setItem(CLOSED, JSON.stringify([...next])) }

  /** Into a folder, or before a request. */
  const drop = async (to: Dragged | null) => {
    const d = drag
    setDrag(null); setOver(null)
    if (!d || (to && to.id === d.id)) return
    if (to?.kind === 'request') {
      const near = requests.find(r => r.id === to.id)!, beside = childrenOf(near.collectionId && folders.some(f => f.id === near.collectionId) ? near.collectionId : null, folders, requests).filter(i => i.at.id !== d.id), at = beside.findIndex(i => i.at.id === near.id)
      const before = beside[at - 1]?.at.order ?? near.order - 1, same = before >= near.order
      // Those that share a place are given one each first.
      if (same) for (const [i, x] of beside.entries()) await act(x.kind === 'folder' ? 'collection.update' : 'request.update', { id: x.at.id, order: i + 1 }, { quiet: true, undo: false })
      const order = same ? at + 0.5 : (before + near.order) / 2
      if (d.kind === 'request') await act('request.update', { id: d.id, collectionId: near.collectionId, projectId: near.projectId, order }, { quiet: true })
      else if (await act('collection.update', { id: d.id, parentId: near.collectionId, order }, { quiet: true })) await moveTo(d.id, near.projectId, folders, requests)
    } else if (d.kind === 'request') await act('request.update', { id: d.id, collectionId: to?.id ?? null, ...(to ? { projectId: folders.find(f => f.id === to.id)!.projectId } : {}) }, { quiet: true })
    else {
      const target = to ? folders.find(f => f.id === to.id)!.projectId : undefined
      if (!await act('collection.update', { id: d.id, parentId: to?.id ?? null }, { quiet: true })) return
      if (target !== undefined) await moveTo(d.id, target, folders, requests)
    }
    if (to?.kind === 'folder') toggle(to.id, false)
  }
  const target = (to: Dragged) => ({
    onDragOver: (e: React.DragEvent) => { if (drag && drag.id !== to.id) { e.preventDefault(); e.stopPropagation(); if (over !== to.id) setOver(to.id) } }, onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); void drop(to) },
    draggable: true, onDragStart: (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', to.id); setDrag(to) }, onDragEnd: () => { setDrag(null); setOver(null) }, 'data-over': over === to.id ? to.kind : undefined,
  })

  const folderMenu = (f: Collection): MenuEntry[] => [{ value: 'request', label: 'New request', icon: <FilePlus2 size={14} /> }, { value: 'folder', label: 'New folder', icon: <FolderPlus size={14} /> }, { value: 'run', label: 'Run…', icon: <Play size={14} /> }, 'divider',
    { value: 'edit', label: 'Edit…', icon: <Pencil size={14} /> }, { value: 'copy', label: 'Duplicate', icon: <Copy size={14} /> }, { value: 'export', label: 'Export for Postman', icon: <Download size={14} /> }, 'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]
  const pickFolder = (f: Collection, v: string) => {
    if (v === 'request') { toggle(f.id, false); startRequest(blankRequest(f.projectId, f.id)) }
    else if (v === 'folder') { toggle(f.id, false); openFolder(null, { projectId: f.projectId, parentId: f.id }) }
    else if (v === 'run') openRunner(f)
    else if (v === 'edit') openFolder(f, f)
    else if (v === 'copy') void createTree({ ...draftOfFolder(f, folders, requests), title: `${f.title} copy`.slice(0, 200) }, f.projectId, f.parentId)
    else if (v === 'export') download(`${f.title.replace(/[^\w.-]+/g, '-')}.postman_collection.json`, JSON.stringify(toPostman(draftOfFolder(f, folders, requests)), null, 2), 'application/json')
    else if (v === 'trash') void act('collection.delete', { id: f.id })
  }
  const pickRequest = (r: ApiRequest, v: string) => {
    if (v === 'edit') openSaveRequest(draftOf(r), 'Edit request', async d => !!await act('request.update', { id: r.id, title: d.title, projectId: d.projectId, collectionId: d.collectionId, about: d.about }, { quiet: true }))
    else if (v === 'copy') void act('request.create', { ...draftOf(r), title: `${r.title} copy`.slice(0, 200) }, { quiet: true }).then(n => { if (n) setParam('request', n.id) })
    else if (v === 'trash') void act('request.delete', { id: r.id })
  }

  const requestRow = (r: ApiRequest, depth: number, where = '') => (
    <li key={r.id} className="api-row" style={{ '--depth': depth } as React.CSSProperties} {...target({ kind: 'request', id: r.id })}>
      <button type="button" className="api-row-open" aria-current={r.id === open || undefined} onClick={() => setParam('request', r.id)}><Method method={drafts[r.id]?.method ?? r.method} url={drafts[r.id]?.url ?? r.url} /><span className="api-row-name">{r.title}{where && <span className="faint"> {where}</span>}</span>{drafts[r.id] && <span className="api-dot" role="img" aria-label="Not saved" />}</button>
      <Menu label={`Actions of ${r.title}`} placement="bottom-end" onPick={(v: string) => pickRequest(r, v)} items={[{ value: 'edit', label: 'Rename or move…', icon: <Pencil size={14} /> }, { value: 'copy', label: 'Duplicate', icon: <Copy size={14} /> }, 'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
        trigger={p => <span className="api-row-more"><IconButton small label={`Actions of ${r.title}`} {...p}><MoreHorizontal size={14} /></IconButton></span>} />
    </li>
  )
  const branch = (id: string | null, depth: number): React.ReactNode => {
    const c = childrenOf(id, folders, requests)
    return <>
      {c.map(i => { if (i.kind === 'request') return requestRow(i.at, depth, depth === 0 && !projectId ? nameOf(i.at.projectId) : ''); const f = i.at, shut = closed.has(f.id), project = depth === 0 && !projectId ? nameOf(f.projectId) : ''; return <li key={f.id}>
        <div className="api-row" style={{ '--depth': depth } as React.CSSProperties} {...target({ kind: 'folder', id: f.id })}>
          <button type="button" className="api-row-open" aria-expanded={!shut} onClick={() => toggle(f.id)}><ChevronRight size={14} className="api-chevron" aria-hidden="true" />{depth > 0 && <Folder size={14} aria-hidden="true" />}<span className="api-row-name">{f.title}{project && <span className="faint"> {project}</span>}</span></button>
          <Menu label={`Actions of ${f.title}`} placement="bottom-end" onPick={(v: string) => pickFolder(f, v)} items={folderMenu(f)} trigger={p => <span className="api-row-more"><IconButton small label={`Actions of ${f.title}`} {...p}><MoreHorizontal size={14} /></IconButton></span>} />
        </div>
        {!shut && <ul>{branch(f.id, depth + 1)}</ul>}
      </li> })}
      {id && !c.length && <li className="api-row-none faint" style={{ '--depth': depth } as React.CSSProperties}>Nothing in it yet</li>}
    </>
  }
  const found = words ? requests.filter(r => `${r.title} ${r.method} ${r.url} ${folders.find(f => f.id === r.collectionId)?.title ?? ''}`.toLowerCase().includes(words)) : []
  return (
    <aside className="api-side" aria-label="Saved requests">
      <div className="api-side-top"><SearchField size="s" value={text} onChange={setText} placeholder="Find a request" aria-label="Find a request" /><Menu label="New" placement="bottom-end" onPick={(v: string) => (v === 'request' ? onNew() : openFolder(null, { projectId, parentId: null }))} items={[{ value: 'request', label: 'New request', icon: <FilePlus2 size={14} /> }, { value: 'folder', label: 'New collection', icon: <FolderPlus size={14} /> }]} trigger={p => <IconButton small label="New" {...p}><Plus size={16} /></IconButton>} /></div>
      {words && !found.length ? <EmptyState compact art="search" title="No request matches" actions={<Button size="s" onClick={() => setText('')}>Clear the search</Button>} />
        : <ul className="api-tree" onDragOver={e => { if (drag) e.preventDefault() }} onDrop={e => { e.preventDefault(); void drop(null) }}>{words ? found.map(r => requestRow(r, 0, folders.find(f => f.id === r.collectionId)?.title)) : branch(null, 0)}</ul>}
    </aside>
  )
}

/** All that is in a folder goes to another project with it. */
export async function moveTo(id: string, projectId: string | null, folders: Collection[], requests: ApiRequest[]) {
  const all = [folders.find(f => f.id === id)!, ...foldersIn(id, folders)]
  for (const f of all) if (f.projectId !== projectId) await act('collection.update', { id: f.id, projectId }, { quiet: true })
  for (const r of requests) if (r.projectId !== projectId && all.some(f => f.id === r.collectionId)) await act('request.update', { id: r.id, projectId }, { quiet: true })
}
