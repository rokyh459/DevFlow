import React, { useState } from 'react'
import { MoreHorizontal, Pencil, SmilePlus, Trash2 } from 'lucide-react'
import type { IssueComment, Reaction } from '@devflow/core/github/reads'
import { ago } from '@devflow/kit/data/format'
import { repoAct, useBusy } from '@devflow/kit/data/hooks'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { Avatar, Button, IconButton, Menu } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'

export const EMOJI: Record<Reaction, string> = { '+1': '👍', '-1': '👎', laugh: '😄', hooray: '🎉', confused: '😕', heart: '❤️', rocket: '🚀', eyes: '👀' }

/** The reactions an item has, each with its count, and a way to add one. */
export function Reactions({ counts, onReact }: { counts: Record<string, number>; onReact?: (r: Reaction) => void }) {
  const shown = Object.entries(counts).filter(([, n]) => n > 0)
  if (!shown.length && !onReact) return null
  return (
    <div className="gh-reactions">
      {shown.map(([k, n]) => <button key={k} type="button" className="gh-reaction" disabled={!onReact} onClick={() => onReact?.(k as Reaction)} aria-label={`${k}: ${n}`}>{EMOJI[k as Reaction]}<span>{n}</span></button>)}
      {onReact && <Menu<Reaction> label="Add a reaction" onPick={onReact} items={(Object.keys(EMOJI) as Reaction[]).map(k => ({ value: k, label: <span className="gh-emoji">{EMOJI[k]}</span>, hint: k }))}
        trigger={p => <IconButton small label="Add a reaction" {...p}><SmilePlus size={14} /></IconButton>} />}
    </div>
  )
}

/** One comment: who wrote it and when, its text and reactions; the author can edit or delete it. */
export function CommentItem({ comment: c, mine, projectId, number, onChanged }: { comment: IssueComment; mine: boolean; projectId: string; number: number; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(c.body)
  const [busy, run] = useBusy()
  const base = { projectId, number, commentId: c.id }
  return (
    <article className="gh-comment">
      <header>
        <Avatar login={c.author} /><strong>{c.author}</strong><span className="faint">{ago(c.at)}{c.edited && ' · edited'}</span>
        <span className="page-spacer" />
        {mine && !editing && <Menu<'edit' | 'delete'> label="Comment actions" placement="bottom-end" onPick={v => {
          if (v === 'edit') { setText(c.body); setEditing(true) }
          else confirmAction('Delete this comment?', 'Deleted on GitHub for everyone.', 'Delete comment', async () => { if (await repoAct('issue.comment.delete', base)) onChanged() })
        }} items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, { value: 'delete', label: 'Delete…', icon: <Trash2 size={14} />, danger: true }]}
          trigger={p => <IconButton small label="Comment actions" {...p}><MoreHorizontal size={15} /></IconButton>} />}
      </header>
      {editing ? (
        <form className="note-composer" onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('issue.comment.edit', { ...base, body: text })) { setEditing(false); onChanged() } }) }}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={4} aria-label="Comment" autoFocus />
          <footer><span className="page-spacer" /><Button small variant="ghost" onClick={() => setEditing(false)}>Cancel</Button><Button small type="submit" variant="primary" loading={busy} disabled={!text.trim()}>Save</Button></footer>
        </form>
      ) : <Markdown source={c.body} />}
      <Reactions counts={c.reactions} onReact={r => run(async () => { if (await repoAct('issue.react', { projectId, number, commentId: c.id, content: r })) onChanged() })} />
    </article>
  )
}
