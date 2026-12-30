import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ArrowLeft, ArrowUpRight, Forward, Inbox, Mail as MailIcon, MapPin, Maximize2, Minimize2, MoreHorizontal, Pencil, Reply, ReplyAll, RotateCcw, Star, Trash2, X } from 'lucide-react'
import { draftOf, mailThread, type Mail } from '@devflow/core/google/api'
import type { GoogleAccount } from '@devflow/core/google/auth'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { downloadMail } from '@devflow/kit/downloads/downloads'
import { downloadItem, mailFormats, pickedFormat } from '@devflow/kit/downloads/formats'
import { googleAct, useGoogle, useGoogleData } from '@devflow/kit/google/google'
import { href } from '@devflow/kit/routing/router'
import { KeyHint, keysNow, PageCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { Button, EmptyState, Ghost, IconButton, Menu, ScrollArea, WindowPanel, useWindow } from '@devflow/ui'
import { compose, type ComposeStart } from '../Compose'
import { Trouble } from '@devflow/kit/google/connect'
import { InDevflow } from '../links-ui'
import { copyGoogleLocation } from '@devflow/kit/data/hooks'
import { MAILS } from '../samples'
import { type Mark, relabel, address, senderName } from './marks'
import { Message } from './Message'

const quoted = (m: Mail) => `\n\nOn ${m.date}, ${m.from} wrote:\n${(m.text ?? '').split(/\r?\n/).map(l => `> ${l}`).join('\n')}`
const again = (prefix: string, subject: string) => (new RegExp(`^${prefix}:`, 'i').test(subject) ? subject : `${prefix}: ${subject}`)

export function Conversation({ id, google, inTrash, onBack, onClose, onMark, onBin, onWrite }: {
  id: string; google: GoogleAccount; onClose?: () => void; inTrash: boolean; onBack: () => void; onMark: (t: { id: string }, as: Mark, quiet?: boolean) => Promise<void>; onBin: () => void; onWrite: (s: ComposeStart) => void
}) {
  const { data: read, error, reload, patch } = useGoogleData('gmail', `thread:${id}`, () => mailThread(id))
  // Until it is read, the same window with a stand-in: going back, closing and full screen work all the while.
  const waiting = !read, mails = read ?? MAILS
  const top = useRef<HTMLHeadingElement>(null)
  const labels = new Set(mails.flatMap(m => m.labels))
  const unread = labels.has('UNREAD')
  const mark = (as: Mark, quiet = true) => {
    patch(ms => ms.map(m => ({ ...m, labels: relabel(m.labels, as) })))
    return onMark({ id }, as, quiet)
  }
  // Open is read, once: marking it unread again after that has to stick.
  const opened = useRef(false)
  // The conversation can fill the screen, to read a wide newsletter or a long thread.
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.documentElement.classList.contains('modal-open')) { e.stopPropagation(); setFull(false) } }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  }, [full])
  const toggleFull = () => setFull(!full)
  // Which were new when it was opened: those start unfolded, also after they are marked read.
  const fresh = useRef<Set<string> | undefined>(undefined)
  if (read && !fresh.current) fresh.current = new Set(read.filter(m => m.labels.includes('UNREAD')).map(m => m.id))
  useEffect(() => {
    if (!read || opened.current) return
    opened.current = true
    if (unread) void mark('read')
    top.current?.focus({ preventScroll: true })
  }, [read])
  if (waiting && error) return <div className="g-mail-loading"><Button size="s" variant="ghost" className="g-mail-back" icon={<ArrowLeft size={14} />} onClick={onBack}>Back</Button><Trouble error={error} service="gmail" retry={reload} /></div>
  if (!mails.length) return <EmptyState art="missing" title="This conversation is gone">It may have been deleted in Gmail.</EmptyState>

  const subject = mails[0].subject || '(no subject)'
  // What a task is about is usually in the latest message someone else sent: quote that one, without what it quotes.
  const asked = [...mails].reverse().find(m => !m.labels.includes('DRAFT') && !m.labels.includes('SENT')) ?? mails.find(m => !m.labels.includes('DRAFT')) ?? mails[0]
  const firstText = (asked.text ?? '').split(/\n(?:On .{6,200}wrote:|-{2,}\s*(?:Original|Forwarded) message)/)[0].trim()
  const sent = mails.filter(m => !m.labels.includes('DRAFT'))
  const last = sent[sent.length - 1]
  const me = google.email.toLowerCase()
  const reply = (m: Mail, all = false) => {
    const fromMe = address(m.from).toLowerCase() === me
    const to = fromMe ? m.to : m.from
    const rest = all ? [...(fromMe ? [] : m.to.split(',')), ...(m.cc ?? '').split(',')].map(s => s.trim()).filter(s => s && address(s).toLowerCase() !== me && address(s).toLowerCase() !== address(to).toLowerCase()) : []
    onWrite({ to, cc: rest.join(', '), subject: again('Re', m.subject), quote: quoted(m), replyTo: m.id })
  }
  const forward = (m: Mail) => onWrite({ subject: again('Fwd', m.subject), quote: `\n\n---------- Forwarded message ----------\nFrom: ${m.from}\nDate: ${m.date}\nSubject: ${m.subject}\nTo: ${m.to}\n\n${m.text ?? ''}`, note: m.files?.length ? 'Attachments aren’t included.' : undefined })
  const editDraft = async (m: Mail) => {
    const draftId = await draftOf(m.id).catch(() => null)
    if (!draftId) return useUi.getState().toast({ text: 'This draft was sent or deleted.', tone: 'error' })
    if (m.files?.length) return useUi.getState().toast({ text: 'This draft has attachments. Finish it in Gmail.' })
    onWrite({ draftId, to: m.to, cc: m.cc, subject: m.subject, text: m.text })
  }
  const dropDraft = (m: Mail) => confirmAction('Delete this draft?', 'Gmail doesn’t keep deleted drafts.', 'Delete draft', async () => {
    const draftId = await draftOf(m.id).catch(() => null)
    if (draftId && await googleAct('gmail.draft.delete', { draftId }) && mails.length === 1) onBack()
  })
  const starred = labels.has('STARRED'), several = !!last && (last.to.includes(',') || !!last.cc), inInbox = labels.has('INBOX')
  const unreadAgain = () => { void mark('unread'); onBack() }
  const body = (
    <>
      {/* In a window it lies over a page with keys of its own: those stay the page's. */}
      <PageCommands runs={waiting || onClose ? {} : {
        'mail.reply': !!last && !inTrash && (() => reply(last)), 'mail.all': several && !inTrash && (() => reply(last, true)), 'mail.forward': !!last && !inTrash && (() => forward(last)),
        'mail.archive': !inTrash && (inInbox ? () => mark('archive', false) : sent.length > 0 && (() => mark('inbox', false))), 'mail.star': () => mark(starred ? 'unstar' : 'star'), 'mail.unread': unreadAgain, 'mail.trash': onBin, 'mail.full': toggleFull,
      }} />
      <header className="g-mail-head">
        <IconButton small className="g-mail-back" label="Back to the list" onClick={onBack}><ArrowLeft size={16} /></IconButton>
        <h2 ref={top} tabIndex={-1}><Ghost on={waiting} quiet><span>{subject}</span></Ghost></h2>
        <span className="g-mail-tools">
          <Ghost on={waiting} quiet>
          <IconButton small label={starred ? 'Take the star off' : 'Star'} shortcut={keysNow('mail.star')} aria-pressed={starred} className="g-thread-star" onClick={() => mark(starred ? 'unstar' : 'star')}><Star size={15} fill={starred ? 'currentColor' : 'none'} /></IconButton>
          {!inTrash && (inInbox
            ? <IconButton small label="Archive" shortcut={keysNow('mail.archive')} onClick={() => mark('archive', false)}><Archive size={15} /></IconButton>
            : sent.length > 0 && <IconButton small label="Move to the inbox" shortcut={keysNow('mail.archive')} onClick={() => mark('inbox', false)}><Inbox size={15} /></IconButton>)}
          </Ghost>
          <IconButton small label={full ? 'Exit full screen' : 'Full screen'} shortcut={keysNow('mail.full')} onClick={toggleFull}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</IconButton>
          <Ghost on={waiting} quiet>
          <IconButton small label={inTrash ? 'Take out of the trash' : 'Move to trash'} shortcut={keysNow('mail.trash')} onClick={onBin}>{inTrash ? <RotateCcw size={15} /> : <Trash2 size={15} />}</IconButton>
          <Menu label="More" placement="bottom-end" onPick={v => { if (v === 'unread') unreadAgain(); else if (pickedFormat(v) !== null) { void downloadMail(subject, [id], pickedFormat(v)!) } else if (v === 'locate') { void copyGoogleLocation({ kind: 'mail', threadId: id, messageId: (last ?? mails[mails.length - 1]).id, subject, people: [...new Set(mails.map(m => m.from))], url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(google.email)}#all/${id}` }) } else window.open(`https://mail.google.com/mail/?authuser=${encodeURIComponent(google.email)}#all/${id}`, '_blank', 'noopener') }}
            items={[{ value: 'unread', label: 'Mark as unread', hint: keysNow('mail.unread'), icon: <MailIcon size={14} /> }, downloadItem(mailFormats()), { value: 'gmail', label: 'Open in Gmail', icon: <ArrowUpRight size={14} /> }, { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> }]}
            trigger={p => <IconButton small label="More" {...p}><MoreHorizontal size={16} /></IconButton>} />
          </Ghost>
          {onClose && <IconButton small label="Close" onClick={onClose}><X size={16} /></IconButton>}
        </span>
      </header>
      <ScrollArea className="g-mail-scroll" focusable={false} key={id}>
        {error && <div className="g-mail-trouble"><Trouble error={error} service="gmail" retry={reload} /></div>}
        <Ghost on={waiting}>
        <div className="g-mail-devflow"><InDevflow from={{ kind: 'mail', id, title: subject.slice(0, 300) }}
          notes={() => ({ title: subject, body: `**${senderName(asked.from)}, ${new Date(asked.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}**\n\n${firstText.split('\n').slice(0, 20).map(l => `> ${l}`).join('\n')}\n\n## Notes\n\n` })}
          task={() => ({ title: subject.replace(/^((re|fwd?|aw|sv):\s*)+/i, ''), description: `From ${senderName(asked.from)} by email:\n\n${firstText.split('\n').slice(0, 20).map(l => `> ${l}`).join('\n')}` })} /></div>
        <div className="g-messages">
          {mails.map(m => (m.labels.includes('DRAFT')
            ? <article key={m.id} className="g-message g-draft"><div><strong>Draft</strong>{m.to && <span className="muted"> to {m.to}</span>}<p className="muted clamp-2">{m.text?.trim() || m.snippet || 'Nothing written yet'}</p></div>
              <div className="g-draft-acts"><Button size="s" variant="ghost" onClick={() => dropDraft(m)}>Delete</Button><Button size="s" icon={<Pencil size={13} />} onClick={() => editDraft(m)}>Continue writing</Button></div></article>
            : <Message key={m.id} m={m} startOpen={m === last || !!fresh.current?.has(m.id)} />))}
        </div>
        {last && !inTrash && <footer className="g-mail-answer">
          <KeyHint id="mail.reply"><Button icon={<Reply size={14} />} onClick={() => reply(last)}>Reply</Button></KeyHint>
          {several && <KeyHint id="mail.all"><Button icon={<ReplyAll size={14} />} onClick={() => reply(last, true)}>Reply to all</Button></KeyHint>}
          <KeyHint id="mail.forward"><Button icon={<Forward size={14} />} onClick={() => forward(last)}>Forward</Button></KeyHint>
        </footer>}
        </Ghost>
      </ScrollArea>
    </>
  )
  // Full screen is the whole DevFlow page, not the browser's: the conversation over everything else, until closed.
  return full ? createPortal(<div className="g-mail-full" role="dialog" aria-modal="true" aria-label={subject}>{body}</div>, document.body) : body
}

/** A conversation in the side sheet, anywhere in DevFlow (?mail=<thread>): read it, answer it, file it, without leaving the page. */
export function MailDetail({ id }: { id: string }) {
  const google = useGoogle()
  const { close } = useWindow()
  if (!google?.services.includes('gmail')) return <WindowPanel label="Conversation"><p className="muted">Connect Gmail in <a href={href('settings/connections')}>Settings → Connections</a> to read this conversation.</p></WindowPanel>
  const mark = async (t: { id: string }, as: Mark, quiet = true) => { await googleAct('gmail.mark', { threadIds: [t.id], as }, { quiet, still: true }) }
  return (
    // Bare: the window's card holds it at the window's height, and the conversation scrolls inside on its own.
    <WindowPanel label="Conversation" bare className="g-mail-sheet">
      <Conversation id={id} google={google} inTrash={false} onBack={close} onMark={mark} onWrite={compose}
        onBin={async () => { if (await googleAct('gmail.trash', { threadIds: [id] }, { still: true })) close() }} />
    </WindowPanel>
  )
}
