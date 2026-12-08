import React, { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Comment } from '../../core/model/schemas'
import { AiBadge, Avatar, Button, IconButton } from '../../ui'
import { act, useMembers, useRecords } from '../../app/hooks'
import { ago, useAuth } from '../../app/Shell'

/** Thread of comments on any record. @login mentions notify that member after the next sync. */
export function Comments({ targetType, targetId }: { targetType: Comment['targetType']; targetId: string }) {
  const comments = useRecords('comment', c => c.targetType === targetType && c.targetId === targetId, [targetType, targetId])
  const members = useMembers()
  const auth = useAuth()
  const [body, setBody] = useState('')
  const sorted = [...(comments ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!body.trim()) return
    if (await act('comment.create', { targetType, targetId, body: body.trim() }, { quiet: true })) setBody('')
  }
  // Suggest @mentions for members when the last word starts with @.
  const partial = /(?:^|\s)@([\w-]*)$/.exec(body)?.[1]
  const suggestions = partial !== undefined ? members.filter(m => m.login.toLowerCase().startsWith(partial.toLowerCase()) && m.login !== auth?.login).slice(0, 5) : []

  return (
    <section className="section">
      <div className="section-head"><h2>Comments <span className="count">{sorted.length || ''}</span></h2></div>
      {sorted.length > 0 && (
        <ol className="comments">
          {sorted.map(c => (
            <li key={c.id}>
              <Avatar login={c.createdBy} />
              <div className="comment-body">
                <div className="comment-meta">
                  <strong>{c.createdBy ? `@${c.createdBy}` : 'You'}</strong>
                  {c.via === 'agent' && <AiBadge />}
                  <time className="faint" dateTime={c.createdAt}>{ago(c.createdAt)}</time>
                  {c.createdBy === (auth?.login ?? null) && (
                    <IconButton small label="Delete comment" className="comment-delete" onClick={() => act('comment.delete', { id: c.id })}><Trash2 size={12} /></IconButton>
                  )}
                </div>
                <p>{highlightMentions(c.body)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <form className="comment-form" onSubmit={send}>
        <textarea className="textarea" rows={2} value={body} onChange={e => setBody(e.target.value)} aria-label="Write a comment"
          placeholder={members.length ? 'Write a comment… @mention a teammate' : 'Write a comment…'}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e) }} style={{ minHeight: '3.5rem' }} />
        {suggestions.length > 0 && (
          <div className="mention-suggest" role="listbox" aria-label="Mention">
            {suggestions.map(m => (
              <button key={m.login} type="button" role="option" aria-selected={false} className="btn quiet small"
                onClick={() => setBody(b => b.replace(/@[\w-]*$/, `@${m.login} `))}>
                <Avatar login={m.login} />@{m.login}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button small variant="primary" type="submit" disabled={!body.trim()}>Comment</Button>
        </div>
      </form>
    </section>
  )
}

const highlightMentions = (text: string) =>
  text.split(/((?:^|\s)@[\w-]+)/g).map((part, i) => /@[\w-]+/.test(part) ? <strong key={i} className="mention">{part}</strong> : part)
