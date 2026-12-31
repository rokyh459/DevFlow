import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CheckCircle2, CircleSlash, MessageSquare, Send, X } from 'lucide-react'
import type { Pull, RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { pullFiles, readKey, reviewComments, reviews as readReviews, reviewThreads, type ReviewComment, type ReviewThread } from '@devflow/core/github/reads'
import { ago, plural } from '@devflow/kit/data/format'
import { repoAct, useBusy } from '@devflow/kit/data/hooks'
import { Avatar, Button, Ghost, Pill, RadioGroup, WindowForm, openWindow, refreshWindow, type Tone } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { Diff, type LineNote, type LineRef } from '@devflow/kit/code/Diff'
import { filesOf } from './samples'
import { useRead } from './useRead'

interface Draft { key: string; path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }
const keyOf = (r: { path: string; line: number; side: string }) => `${r.path}:${r.side}:${r.line}`

const STATE: Record<string, { text: string; tone: Tone }> = {
  APPROVED: { text: 'Approved', tone: 'green' }, CHANGES_REQUESTED: { text: 'Asked for changes', tone: 'red' }, COMMENTED: { text: 'Commented', tone: undefined }, DISMISSED: { text: 'Dismissed', tone: undefined },
}

/**
 * Files changed, as a review: comment on any line (now, or kept for the review), read and answer the threads
 * already there, resolve them, then send the review as approve, ask for changes or comment.
 */
export function PullReview({ project, snap, pull }: { project: Project; snap: RepoSnapshot; pull: Pull }) {
  const repo = project.repo!
  const files = useRead(readKey(repo, 'pull-files', pull.number, pull.headSha), () => pullFiles(repo, pull.number), filesOf(pull.files))
  const comments = useRead(readKey(repo, 'review-comments', pull.number), () => reviewComments(repo, pull.number), [])
  const threads = useRead(readKey(repo, 'review-threads', pull.number), () => reviewThreads(repo, pull.number).catch(() => [] as ReviewThread[]), [])
  const [open, setOpen] = useState<LineRef | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const base = { projectId: project.id, number: pull.number }
  const reload = () => { comments.reload(); threads.reload() }
  // The review is a window of its own: a comment added or removed on a line while it's open goes into it. Not from a
  // page opened again later, which has none of those comments.
  const reviewId = `review-${repo}-${pull.number}`
  const started = useRef(false)
  const form = (close: () => void) => <ReviewForm pull={pull} drafts={drafts} base={base} onClose={close} onSent={() => { setDrafts([]); close(); reload() }} />
  const review = () => { started.current = true; refreshWindow(reviewId, form); openWindow(form, { id: reviewId, icon: <Send size={16} /> }) }
  useEffect(() => { if (started.current) refreshWindow(reviewId, form) }, [drafts, pull])

  const notes = useMemo<LineNote[]>(() => {
    const out: LineNote[] = []
    const all = comments.data ?? []
    const roots = all.filter(c => !c.replyTo)
    for (const root of roots) {
      const replies = all.filter(c => c.replyTo === root.id)
      const thread = threads.data?.find(t => t.commentIds.includes(root.id))
      out.push({ id: `c${root.id}`, path: root.path, line: root.line, side: root.side, render: <Thread root={root} replies={replies} thread={thread} base={base} onChanged={reload} /> })
    }
    for (const d of drafts) out.push({ id: `d${d.key}`, path: d.path, line: d.line, side: d.side, render: <div className="review-draft"><Pill tone="amber">Pending</Pill><Markdown source={d.body} /><Button small variant="ghost" icon={<X size={13} />} onClick={() => setDrafts(x => x.filter(y => y.key !== d.key))}>Remove</Button></div> })
    if (open) out.push({ id: 'composer', path: open.path, line: open.line, side: open.side, render: <Composer at={open} sha={pull.headSha} base={base}
      onCancel={() => setOpen(null)} onDone={() => { setOpen(null); reload() }}
      onAdd={body => { setDrafts(x => [...x.filter(y => y.key !== keyOf(open)), { key: keyOf(open), path: open.path, line: open.line, side: open.side, body }]); setOpen(null) }} /> })
    return out
  }, [comments.data, threads.data, drafts, open])

  if (files.error) return <p className="notice amber">{files.error}</p>
  if (!files.data) return <Ghost><PullReview project={project} snap={snap} pull={pull} /></Ghost>
  const unresolved = threads.data?.filter(t => !t.resolved).length ?? 0
  return (
    <Ghost on={false}>
      <div className="review-bar">
        <span className="muted">{plural(files.data.length, 'file')}{!!threads.data?.length && <> · {unresolved ? `${plural(unresolved, 'open thread')}` : 'every thread resolved'}</>}</span>
        <span className="page-spacer" />
        {pull.state === 'open' && <Button small variant={drafts.length ? 'primary' : 'secondary'} icon={<Send size={13} />} onClick={review}>{drafts.length ? `Send review (${drafts.length})` : 'Review…'}</Button>}
      </div>
      <Diff files={files.data} notes={notes} onComment={pull.state === 'open' ? setOpen : undefined}
        fileUrl={x => `${snap.url}/blob/${pull.headSha}/${x.filename.split('/').map(encodeURIComponent).join('/')}`} />
    </Ghost>
  )
}

function Composer({ at, sha, base, onCancel, onDone, onAdd }: { at: LineRef; sha: string; base: { projectId: string; number: number }; onCancel: () => void; onDone: () => void; onAdd: (body: string) => void }) {
  const [text, setText] = useState('')
  const [busy, run] = useBusy()
  const suggest = () => setText(t => `${t}${t ? '\n' : ''}\`\`\`suggestion\n\n\`\`\``)
  return (
    <form className="note-composer review-composer" onSubmit={e => { e.preventDefault(); if (text.trim()) onAdd(text.trim()) }}>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3} autoFocus aria-label={`Comment on line ${at.line}`} placeholder={`Comment on line ${at.line}`}
        onKeyDown={e => { if (e.key === 'Escape') onCancel() }} />
      <footer>
        {at.side === 'RIGHT' && <Button small variant="ghost" onClick={suggest}>Suggest a change</Button>}
        <span className="page-spacer" />
        <Button small variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button small disabled={!text.trim()} loading={busy} onClick={() => run(async () => { if (await repoAct('pr.line.comment', { ...base, sha, path: at.path, line: at.line, side: at.side, body: text.trim() })) onDone() })}>Comment now</Button>
        <Button small type="submit" variant="primary" disabled={!text.trim()}>Add to review</Button>
      </footer>
    </form>
  )
}

function Thread({ root, replies, thread, base, onChanged }: { root: ReviewComment; replies: ReviewComment[]; thread?: ReviewThread; base: { projectId: string; number: number }; onChanged: () => void }) {
  const [folded, setFolded] = useState(!!thread?.resolved)
  const [text, setText] = useState('')
  const [replying, setReplying] = useState(false)
  const [busy, run] = useBusy()
  const resolve = (resolved: boolean) => thread && run(async () => { if (await repoAct('pr.thread.resolve', { ...base, threadId: thread.id, resolved })) { setFolded(resolved); onChanged() } })
  return (
    <div className={`review-thread${thread?.resolved ? ' resolved' : ''}`}>
      {folded ? (
        <button type="button" className="review-folded" onClick={() => setFolded(false)}><CheckCircle2 size={13} />Resolved · {root.author}: {root.body.split('\n')[0]}</button>
      ) : <>
        {[root, ...replies].map(c => (
          <article key={c.id} className="gh-comment">
            <header><Avatar login={c.author} /><strong>{c.author}</strong><span className="faint">{ago(c.at)}{thread?.outdated && c === root && ' · outdated'}</span></header>
            <Markdown source={c.body} />
          </article>
        ))}
        {replying ? (
          <form className="note-composer" onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('pr.line.reply', { ...base, commentId: root.id, body: text.trim() })) { setText(''); setReplying(false); onChanged() } }) }}>
            <textarea value={text} onChange={e => setText(e.target.value)} rows={2} autoFocus aria-label="Reply" />
            <footer><span className="page-spacer" /><Button small variant="ghost" onClick={() => setReplying(false)}>Cancel</Button><Button small type="submit" variant="primary" loading={busy} disabled={!text.trim()}>Reply</Button></footer>
          </form>
        ) : (
          <div className="button-row">
            <Button small variant="ghost" icon={<MessageSquare size={13} />} onClick={() => setReplying(true)}>Reply</Button>
            {thread && <Button small variant="ghost" icon={thread.resolved ? <CircleSlash size={13} /> : <Check size={13} />} disabled={busy} onClick={() => resolve(!thread.resolved)}>{thread.resolved ? 'Unresolve' : 'Resolve'}</Button>}
          </div>
        )}
      </>}
    </div>
  )
}

function ReviewForm({ pull, drafts, base, onClose, onSent }: { pull: Pull; drafts: Draft[]; base: { projectId: string; number: number }; onClose: () => void; onSent: () => void }) {
  const [event, setEvent] = useState<'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'>('COMMENT')
  const [body, setBody] = useState('')
  const [busy, run] = useBusy()
  const empty = event !== 'APPROVE' && !body.trim() && !drafts.length
  return (
    <WindowForm title={`Review #${pull.number}`} description={drafts.length ? `With ${plural(drafts.length, 'comment')} on lines.` : pull.title}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('pr.review', { ...base, event, body, sha: pull.headSha, comments: drafts.map(d => ({ path: d.path, line: d.line, side: d.side, body: d.body })) })) onSent() }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon={<Send size={14} />} loading={busy} disabled={empty}>Send review</Button></>}>
      <div className="form-grid">
        <textarea className="input" value={body} onChange={e => setBody(e.target.value)} rows={5} aria-label="Review" placeholder="What you think, as a whole (Markdown)" autoFocus />
        <RadioGroup legend="Verdict" value={event} onChange={setEvent} options={[
          { value: 'COMMENT', label: 'Comment', description: 'Feedback, without approving.' },
          { value: 'APPROVE', label: 'Approve', description: 'Good to merge.' },
          { value: 'REQUEST_CHANGES', label: 'Ask for changes', description: 'Must be dealt with before merging.' },
        ]} />
      </div>
    </WindowForm>
  )
}

/** Who has reviewed, each with their latest verdict. */
export function Reviewers({ repo, pull }: { repo: string; pull: Pull }) {
  const r = useRead(readKey(repo, 'reviews', pull.number), () => readReviews(repo, pull.number))
  if (!r.data) return null
  const latest = new Map<string, (typeof r.data)[number]>()
  for (const x of r.data) if (x.author && x.state !== 'PENDING' && (x.state !== 'COMMENTED' || !latest.has(x.author))) latest.set(x.author, x)
  const waiting = pull.reviewers.filter(l => !latest.has(l))
  if (!latest.size && !waiting.length) return null
  return (
    <p className="gh-reviewers">
      {[...latest.values()].map(x => <span key={x.author} className="gh-person"><Avatar login={x.author} />{x.author}<Pill tone={STATE[x.state]?.tone}>{STATE[x.state]?.text ?? x.state}</Pill></span>)}
      {waiting.map(l => <span key={l} className="gh-person"><Avatar login={l} />{l}<Pill>Asked</Pill></span>)}
    </p>
  )
}
