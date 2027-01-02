import React, { useState } from 'react'
import { CircleCheck, ExternalLink, MessagesSquare, Plus, RotateCcw, Reply, X } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import { readKey } from '@devflow/core/github/reads'
import { discussion, discussions, type Discussion, type DiscussionComment } from '@devflow/core/github/safety'
import { ago, plural } from '@devflow/kit/data/format'
import { repoAct, useBusy, useRecord } from '@devflow/kit/data/hooks'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { setParam } from '@devflow/kit/routing/router'
import { Avatar, Button, ButtonLink, EmptyState, Ghost, Pill, WindowPanel, type TableColumn, type TableFilter } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { repoSettings } from './account/forms'
import { GhList } from './lists'
import { DISCUSSION, DISCUSSIONS } from './samples'
import { useRead } from './useRead'
import '@devflow/kit/layout/detail.css'

const columns: TableColumn<Discussion>[] = [
  { id: 'title', header: 'Title', hideable: false, card: 'title', sortValue: d => d.title.toLowerCase(), searchValue: d => `${d.title} ${d.category} ${d.author}`, cell: d => d.title },
  { id: 'updated', header: 'Updated', sortValue: d => new Date(d.updatedAt), searchValue: () => '', cell: d => ago(d.updatedAt) },
]

/** The repo's discussions. Each opens at the side, with its answers. */
export function Discussions({ project, snap }: { project: Project; snap: RepoSnapshot }) {
  const [pages, setPages] = useState(1)
  const r = useRead(readKey(snap.repo, 'discussions', pages), async () => {
    let d = await discussions(snap.repo)
    const items = [...d.items]
    for (let i = 1; i < pages && d.more; i++) { d = await discussions(snap.repo, d.next); items.push(...d.items) }
    return { ...d, items }
  })
  // "More" reads a longer list: the one that was there stays until it is in.
  const [last, setLast] = useState(r.data)
  if (r.data && r.data !== last) setLast(r.data)
  const d = r.data ?? last, items = d?.items ?? DISCUSSIONS, open = (x: Discussion) => setParam('discussion', String(x.number))
  const start = () => openForm({
    title: 'New discussion', submitLabel: 'Start discussion', icon: <MessagesSquare size={16} />,
    fields: [
      { key: 'title', label: 'Title', required: true }, { key: 'category', label: 'Category', type: 'select', initial: d!.categories[0]?.name, options: d!.categories.map(c => ({ value: c.name, label: c.name, hint: c.about || undefined })) },
      { key: 'body', label: 'Text', type: 'textarea', required: true, placeholder: 'Markdown works' },
    ],
    onSubmit: async v => { if (!(await repoAct('discussion.open', { projectId: project.id, title: v.title, category: v.category, body: v.body }))) return 'GitHub didn’t accept it.'; r.reload() },
  })
  const filters: TableFilter<Discussion>[] = [
    { id: 'category', label: 'Category', options: [...new Set(items.map(x => x.category))].map(v => ({ value: v, label: v })), value: x => x.category },
    { id: 'state', label: 'State', options: [{ value: 'open', label: 'Open' }, { value: 'answered', label: 'Answered' }, { value: 'closed', label: 'Closed' }], value: x => [x.closed ? 'closed' : 'open', ...(x.answered ? ['answered'] : [])] },
  ]
  if (r.error && !d) return <p className="notice amber">{r.error}</p>
  if (d && !d.on) return <EmptyState art="notes" title="Discussions are off" actions={snap.canPush && <Button onClick={() => void repoSettings(snap.repo)}>Open the repo’s settings</Button>}>Turn them on in the repo’s settings.</EmptyState>
  return <Ghost on={!d}>{!items.length ? d && <EmptyState art="notes" title="No discussions yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={start}>New discussion</Button>}>Start one for a question or an idea.</EmptyState> : (
    <GhList id="discussions" projectId={project.id} noun={['discussion', 'discussions']} items={items} columns={columns} filters={filters} rowId={x => String(x.number)} open={open}
      actions={<Button small icon={<Plus size={14} />} onClick={start}>New discussion</Button>} more={d?.more ? { load: () => setPages(n => n + 1), loading: !r.data && !r.error, failed: !!r.error } : null} icon={() => ({ icon: <MessagesSquare size={18} /> })}
      row={x => (
        <div key={x.number} className="row gh-row">
          <button type="button" className="row-open" aria-label={`Open discussion ${x.title}`} onClick={() => open(x)} />
          {x.answered ? <CircleCheck size={16} className="gh open" aria-label="Answered" /> : <MessagesSquare size={16} className="gh" aria-label="Discussion" />}
          <div className="gh-main"><span className="row-title">{x.title}</span><span className="faint">#{x.number} · {x.category} · {x.author}</span></div>
          <div className="row-meta">{x.closed && <Pill>Closed</Pill>}{x.answered && <Pill tone="green">Answered</Pill>}{x.comments > 0 && <span>{plural(x.comments, 'comment')}</span>}<span>{ago(x.updatedAt)}</span></div>
        </div>)} />)}</Ghost>
}

export function DiscussionDetail({ projectId, number }: { projectId: string; number: number }) {
  const project = useRecord('project', projectId), repo = project?.repo
  const r = useRead(repo ? readKey(repo, 'discussion', number) : null, () => discussion(repo!, number))
  const [text, setText] = useState(''), [replyTo, setReplyTo] = useState<DiscussionComment | null>(null), [busy, run] = useBusy()
  if (project === null) return null
  const d = r.data ?? DISCUSSION, base = { projectId, number }
  const send = () => run(async () => { if (await repoAct('discussion.comment', { ...base, body: text.trim(), ...(replyTo ? { replyTo: replyTo.id } : {}) })) { setText(''); setReplyTo(null); r.reload() } })
  const said = (c: { id: string; author: string | null; body: string; at: string }, extra?: React.ReactNode) => <>
    <header><Avatar login={c.author} /><strong>{c.author ?? 'Someone'}</strong><span className="muted">{ago(c.at)}</span>{extra}</header><Markdown source={c.body} />
  </>
  return (
    <WindowPanel label="Discussion details" name={r.data ? `#${number} ${d.title}` : `Discussion #${number}`} header={<span className="detail-crumb"><MessagesSquare size={14} />{repo} #{number}</span>}>
      {r.error ? <p className="notice amber">{r.error}</p> : <Ghost on={!r.data}>
        <h2 className="detail-title">{d.title}</h2>
        <p className="pr-status"><Pill tone={d.answered ? 'green' : undefined}>{d.answered ? 'Answered' : d.closed ? 'Closed' : 'Open'}</Pill><span className="muted">{d.category} · {d.author} · {ago(d.at)}</span></p>
        <div className="button-row">
          <ButtonLink size="s" href={d.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
          <Button small icon={d.closed ? <RotateCcw size={13} /> : <CircleCheck size={13} />} disabled={busy} onClick={() => run(async () => { if (await repoAct('discussion.close', { ...base, closed: !d.closed })) r.reload() })}>{d.closed ? 'Reopen' : 'Close'}</Button>
        </div>
        {d.body ? <Markdown source={d.body} /> : <p className="faint">No text.</p>}
        <section className="section">
          <div className="section-head"><h2>Answers {d.thread.length > 0 && <span className="count">{d.thread.length}</span>}</h2></div>
          {d.thread.map(c => (
            <article key={c.id} className="gh-comment" data-answer={c.answer || undefined}>
              {said(c, <>{c.answer && <Pill tone="green">Answer</Pill>}<span className="page-spacer" />
                {d.answerable && c.canAnswer && <Button small variant="ghost" icon={c.answer ? <X size={13} /> : <CircleCheck size={13} />} disabled={busy} onClick={() => run(async () => { if (await repoAct('discussion.answer', { projectId, commentId: c.id, on: !c.answer })) r.reload() })}>{c.answer ? 'Unmark' : 'Mark as answer'}</Button>}
                <Button small variant="ghost" icon={<Reply size={13} />} onClick={() => setReplyTo(c)}>Reply</Button></>)}
              {c.replies.map(x => <div key={x.id} className="gh-reply">{said(x)}</div>)}
            </article>))}
          <form className="note-composer" onSubmit={e => { e.preventDefault(); if (text.trim()) send() }}>
            <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={replyTo ? `Reply to ${replyTo.author}` : 'Answer on GitHub as yourself'} aria-label={replyTo ? 'Reply' : 'Answer'} />
            <footer>{replyTo && <Button small variant="quiet" icon={<X size={13} />} onClick={() => setReplyTo(null)}>Not a reply</Button>}<span className="page-spacer" /><Button small type="submit" variant="primary" loading={busy} disabled={!text.trim()}>{replyTo ? 'Reply' : 'Comment'}</Button></footer>
          </form>
        </section>
      </Ghost>}
    </WindowPanel>
  )
}
