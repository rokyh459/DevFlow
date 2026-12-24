import React, { useState } from 'react'
import { ArrowLeft, CircleDot, ExternalLink, GitPullRequest, Lock, MoreHorizontal, Pencil, Plus, SquareKanban, StickyNote, Trash2 } from 'lucide-react'
import { board as readBoard, columnsOf, type BoardItem, type BoardView } from '../../core/github/work'
import { plural } from '../../app/format'
import { confirmAction, openForm } from '../../app/FormDialog'
import { href } from '../../app/router'
import { Avatar, Button, ButtonLink, EmptyState, Ghost, IconButton, Menu, Pill, ScrollArea, SearchField } from '../../ui'
import { ScopeNotice } from '../github/ScopeNotice'
import { useOpenWork } from './inbox'
import { visit } from './lists'
import { BOARD } from './samples'
import { accountAct, Problem, useAccount, useSeen } from './shared'

const REFUSED = 'GitHub didn’t accept it.'
const ICON = { issue: CircleDot, pr: GitPullRequest, draft: StickyNote, hidden: Lock }

export const newBoard = () => openForm({
  title: 'New board', description: 'A GitHub Projects board on your account.', submitLabel: 'Create board', icon: <SquareKanban size={16} />, fields: [{ key: 'title', label: 'Title', required: true, placeholder: 'Launch' }],
  onSubmit: async v => { if (!(await accountAct('account.board.create', { title: v.title }))) return REFUSED },
})
const editBoard = (b: BoardView) => openForm({
  title: `Edit ${b.title}`, submitLabel: 'Save board', icon: <Pencil size={16} />,
  fields: [{ key: 'title', label: 'Title', required: true, initial: b.title }, { key: 'about', label: 'Description', initial: b.about }, { key: 'closed', label: 'Closed', type: 'checkbox', initial: b.closed ? 'true' : '', hint: 'It keeps everything on it, and leaves your open boards.' }],
  onSubmit: async v => {
    const next = { ...(v.title !== b.title ? { title: v.title } : {}), ...(v.about !== b.about ? { about: v.about } : {}), ...((v.closed === 'true') !== b.closed ? { closed: v.closed === 'true' } : {}) }
    if (Object.keys(next).length && !(await accountAct('account.board.edit', { board: b.id, ...next }))) return REFUSED
  },
})
/** An issue or pull request by its address or owner/name#12; anything else becomes a draft. */
const addTo = (b: BoardView, column?: string) => openForm({
  title: column ? `Add to ${column}` : `Add to ${b.title}`, submitLabel: 'Add', icon: <Plus size={16} />,
  fields: [{ key: 'what', label: 'What', required: true, placeholder: 'A title, or owner/name#12', hint: 'Paste an issue or pull request, or write a title for a draft.' }],
  onSubmit: async v => {
    const at = /(?:github\.com\/)?([\w.-]+\/[\w.-]+)(?:#|\/(?:issues|pull)\/)(\d+)/.exec(v.what)
    const r = await accountAct<{ item: string }>('account.board.add', { board: b.id, ...(at ? { repo: at[1], number: Number(at[2]) } : { title: v.what }) })
    if (!r) return REFUSED
    if (column) await accountAct('account.board.set', { item: r.item, field: columnsOf(b)!.name, value: column })
  },
})

/** One GitHub Projects board: its items in columns by status. Drag a card, or use its menu. */
export function BoardPage({ id }: { id: string }) {
  const r = useAccount(`board-${id}`, () => readBoard(id))
  const seen = useSeen(`board-${id}`, r.data, BOARD)
  const [find, setFind] = useState(''), [over, setOver] = useState<string | null>(null)
  // Where a card was just put, until GitHub's answer says the same.
  const [moved, setMoved] = useState<Record<string, string | null>>({})
  const openWork = useOpenWork()
  const back = <ButtonLink size="s" variant="ghost" href={href('github/projects')} icon={<ArrowLeft size={14} />}>All boards</ButtonLink>
  if (r.error && !r.data) return <><div className="toolbar">{back}</div><ScopeNotice scope="project" /><Problem error={r.error} retry={r.reload} /></>
  const b = r.data ?? seen, field = columnsOf(b), words = find.trim().toLowerCase()
  const at = (i: BoardItem) => (i.id in moved ? moved[i.id] : field ? i.values[field.name] ?? null : null)
  const shown = b.items.filter(i => !words || `${i.title} ${i.repo} #${i.number} ${i.assignees.join(' ')} ${Object.values(i.values).join(' ')}`.toLowerCase().includes(words))
  const columns = [...(shown.some(i => !at(i)) || !field ? [null] : []), ...(field?.options.map(o => o.name) ?? [])]
  const move = async (i: BoardItem, to: string | null) => {
    if (!field || at(i) === to) return
    setMoved(m => ({ ...m, [i.id]: to }))
    if (!(await accountAct('account.board.set', { item: i.id, field: field.name, value: to }))) setMoved(({ [i.id]: _, ...m }) => m)
  }
  const open = (i: BoardItem) => { if (i.repo && i.url) openWork({ repo: i.repo, number: i.number, url: i.url }, i.kind === 'pr'); else visit(b.url) }
  return <>
    <ScopeNotice scope="project" />
    <Ghost on={!r.data}><div className="stack">
      <div className="toolbar">
        {back}<h2 className="acc-board-title">{b.title}</h2>{b.closed && <Pill>Closed</Pill>}<span className="muted">{plural(b.total, 'item')}</span>
        <span className="page-spacer" />
        <SearchField wrapperClassName="toolbar-search" size="s" aria-label="Find on this board" value={find} onChange={setFind} placeholder="Find items…" />
        {b.canEdit && <Button small icon={<Plus size={14} />} onClick={() => addTo(b)}>Add item</Button>}
        {b.canEdit && <IconButton small label="Edit board" onClick={() => editBoard(b)}><Pencil size={14} /></IconButton>}
        <IconButton small label="Open this board on GitHub" onClick={() => visit(b.url)}><ExternalLink size={14} /></IconButton>
      </div>
      {b.total > b.items.length && b.items.length >= 500 && <p className="notice">Only the first 500 items are shown here.</p>}
      {!b.items.length ? r.data && <EmptyState art="timeline" title="Nothing on this board yet" actions={b.canEdit && <Button variant="primary" icon={<Plus size={14} />} onClick={() => addTo(b)}>Add item</Button>}>Put issues and pull requests of any repo on it, or drafts.</EmptyState> : (
        <ScrollArea axis="x" className="board-scroll" innerClassName="board" role="list" aria-label={b.title} focusable={false}>
          {columns.map(name => {
            const items = shown.filter(i => at(i) === name), key = name ?? ''
            return (
              <section key={key} className="board-col" data-over={over === key} role="listitem" aria-label={`${name ?? 'No status'}, ${plural(items.length, 'item')}`}
                onDragOver={e => { e.preventDefault(); setOver(key) }} onDragLeave={() => setOver(o => (o === key ? null : o))}
                onDrop={e => { e.preventDefault(); setOver(null); const i = b.items.find(i => i.id === e.dataTransfer.getData('text/github-item')); if (i) void move(i, name) }}>
                <header className="board-col-head"><span>{name ?? (field ? `No ${field.name.toLowerCase()}` : 'Everything')}</span><span className="key">{items.length}</span></header>
                <div className="board-cards">{items.map(i => {
                  const Icon = ICON[i.kind]
                  return (
                    <article key={i.id} className="item-card board-card" draggable={b.canEdit && !!field} onDragStart={e => { e.dataTransfer.setData('text/github-item', i.id); e.dataTransfer.effectAllowed = 'move' }}>
                      <button className="row-open" aria-label={`Open ${i.title}`} onClick={() => open(i)} />
                      <div className="board-card-top"><span className="key acc-item"><Icon size={13} />{i.repo ? `${i.repo.split('/')[1]} #${i.number}` : i.kind === 'draft' ? 'Draft' : 'Private'}</span>
                        {b.canEdit && <Menu label={`Move ${i.title}`} onPick={(v: string) => (v === '-remove' ? confirmAction(`Take “${i.title}” off the board?`, i.kind === 'draft' ? 'It is a draft, so it is deleted.' : 'The issue or pull request itself stays.', 'Take it off', () => accountAct('account.board.remove', { item: i.id })) : void move(i, v))}
                          items={[...(field?.options ?? []).map(o => ({ value: o.name, label: o.name, checked: o.name === at(i) })), 'divider', { value: '-remove', label: 'Take off the board…', icon: <Trash2 size={14} />, danger: true }]}
                          trigger={p => <IconButton small label={`Move ${i.title}`} className="board-card-menu" {...p}><MoreHorizontal size={14} /></IconButton>} />}</div>
                      <p className={i.state && i.state !== 'open' ? 'done' : ''}>{i.title}</p>
                      {(i.assignees.length > 0 || Object.keys(i.values).length > (field && i.values[field.name] ? 1 : 0)) && <div className="board-card-meta">
                        {Object.entries(i.values).filter(([k, v]) => k !== field?.name && v).map(([k, v]) => <span key={k} title={k}>{v}</span>)}
                        {i.assignees.map(a => <Avatar key={a} login={a} />)}
                      </div>}
                    </article>
                  )
                })}</div>
                {b.canEdit && name && <button type="button" className="board-add" onClick={() => addTo(b, name)}><Plus size={14} />Add item</button>}
              </section>
            )
          })}
        </ScrollArea>)}
    </div></Ghost>
  </>
}
