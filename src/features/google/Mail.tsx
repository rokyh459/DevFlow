import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ArrowLeft, ArrowUpRight, CheckSquare, Download, FolderKanban, FolderPlus, Forward, Inbox, Mail as MailIcon, ImageOff, MapPin, MailOpen, Maximize2, Minimize2, MoreHorizontal, NotebookPen, Paperclip, Pencil, Reply, ReplyAll, RotateCcw, Star, Tag, Trash2, X } from 'lucide-react'
import { draftOf, mailFile, mailLabels, mailThread, mailThreads, type Mail, type MailFile, type MailThread } from '../../core/google/api'
import type { GoogleAccount } from '../../core/google/auth'
import { confirmAction } from '../../app/FormDialog'
import { downloadFiles, downloadMail, downloadMailbox } from '../../app/downloads'
import { MAIL_FORMATS, downloadItem, mailFormats, pickedFormat } from '../../app/formats'
import { Bundle, safeName } from '../../core/export/bundle'
import { day, fileSize, todayIso } from '../../app/format'
import { googleAct, useGoogle, useGoogleData, useGooglePages } from '../../app/google'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { KeyHint, keysNow, PageCommands, useCommands } from '../../app/shortcuts'
import { Thumb } from '../../app/Thumb'
import { MAX_PICTURE, isPicture, pictureType } from '../../core/media/thumb'
import { Page, ProjectMark } from '../../app/Shell'
import type { Project } from '../../core/model/schemas'
import { useUi } from '../../app/state'
import { Button, EmptyState, Ghost, IconButton, Menu, ScrollArea, SearchField, Select, WindowPanel, TabNav, type ArtName, useTicks, useWindow } from '../../ui'
import { PageFrame } from '../docs/PageFrame'
import { isoDay } from './calendar-time'
import { compose, type ComposeStart } from './Compose'
import { AgentNote, Reload, Trouble } from './Google'
import { InDevflow, makeTask, addToProjectOf, takeNotesOn, useInProjects } from './links-ui'
import { taskKey } from '../../core/model/plan'
import { copyGoogleLocation, placeHref } from '../../app/hooks'
import { MAILS, THREADS } from './samples'
import { isDesigned, originalHtml, readingHtml, textHtml } from './mailHtml'

const BOXES: { id: string; label: string; google?: string; empty: string; art?: ArtName }[] = [
  { id: 'inbox', label: 'Inbox', google: 'INBOX', empty: 'Your inbox is empty', art: 'clear' }, { id: 'starred', label: 'Starred', google: 'STARRED', empty: 'Nothing is starred' },
  { id: 'sent', label: 'Sent', google: 'SENT', empty: 'You haven’t sent anything' }, { id: 'drafts', label: 'Drafts', google: 'DRAFT', empty: 'No drafts' },
  { id: 'all', label: 'All mail', empty: 'No mail' }, { id: 'spam', label: 'Spam', google: 'SPAM', empty: 'No spam', art: 'clear' }, { id: 'trash', label: 'Trash', google: 'TRASH', empty: 'The trash is empty', art: 'trash' },
]
type Mark = 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'inbox'
const CHANGE: Record<Mark, { add?: string; remove?: string }> = { read: { remove: 'UNREAD' }, unread: { add: 'UNREAD' }, star: { add: 'STARRED' }, unstar: { remove: 'STARRED' }, archive: { remove: 'INBOX' }, inbox: { add: 'INBOX' } }
const relabel = (labels: string[], as: Mark) => [...labels.filter(l => l !== CHANGE[as].remove && l !== CHANGE[as].add), ...(CHANGE[as].add ? [CHANGE[as].add!] : [])]
const senderName = (s: string) => s.replace(/<[^>]*>/, '').replace(/^\s*"?|"?\s*$/g, '').trim() || s.replace(/[<>]/g, '')
const address = (s: string) => /<([^>]+)>/.exec(s)?.[1] ?? s.trim()
const when = (ms: number) => { const d = new Date(ms); return isoDay(d) === todayIso() ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : day(isoDay(d)) }

/** Gmail: the conversations of a box or a search on the left, the open one beside them. #/google/gmail/<box>/<thread>, ?q=. */
export function MailPage({ google }: { google: GoogleAccount }) {
  const { path, params } = useRoute()
  const boxId = path[2] ?? 'inbox'
  const openId = path[3]
  const text = params.get('q') ?? ''
  const labels = useGoogleData('gmail', 'labels', mailLabels)
  const own = (labels.data ?? []).filter(l => l.type === 'user').sort((a, b) => a.name.localeCompare(b.name))
  const box = BOXES.find(b => b.id === boxId) ?? { id: boxId, label: own.find(l => l.id === boxId)?.name ?? 'Label', google: boxId, empty: 'Nothing has this label' }
  const list = useGooglePages<MailThread>('gmail', `mail:${box.id}:${text}`, page => mailThreads({ label: text ? undefined : box.google, text: text || undefined, page }).then(r => ({ items: r.threads, next: r.nextPageToken })))
  const inProjects = useInProjects('mail')
  const taskFrom = (t: MailThread) => makeTask({ from: { kind: 'mail', id: t.id, title: (t.subject || '(no subject)').slice(0, 300) }, title: (t.subject || '(no subject)').replace(/^((re|fwd?|aw|sv):\s*)+/i, ''), description: `From ${t.people.join(', ')} by email:\n\n> ${t.snippet}` })
  const [query, setQuery] = useState(text)
  useEffect(() => setQuery(text), [text])
  useEffect(() => {
    if (query === text) return
    const t = setTimeout(() => setParam('q', query.trim() || null), 450)
    return () => clearTimeout(t)
  }, [query])
  const go = (id?: string) => navigate(['google/gmail', box.id, id].filter(Boolean).join('/'), { q: text })
  const inTrash = box.id === 'trash'
  const listRef = useRef<HTMLDivElement>(null), shown = list.items ?? []

  /** Shown at once; Google hears about it right after. What no longer belongs in this box leaves the list. */
  const mark = async (t: Pick<MailThread, 'id'>, as: Mark, quiet = true) => {
    const gone = !text && ((as === 'archive' && box.id === 'inbox') || (as === 'unstar' && box.id === 'starred') || (as === 'inbox' && box.id === 'spam'))
    list.patch(items => (gone ? items.filter(x => x.id !== t.id) : items.map(x => (x.id === t.id ? { ...x, unread: as === 'unread' || (as !== 'read' && x.unread), starred: as === 'star' || (as !== 'unstar' && x.starred), labels: relabel(x.labels, as) } : x))))
    if (gone && openId === t.id) go()
    await googleAct('gmail.mark', { threadIds: [t.id], as }, { quiet, still: true })
  }
  const bin = async (t: Pick<MailThread, 'id'>) => {
    list.patch(items => items.filter(x => x.id !== t.id))
    if (openId === t.id) go()
    await googleAct(inTrash ? 'gmail.untrash' : 'gmail.trash', { threadIds: [t.id] }, { still: true })
  }
  /** The same for all that is ticked, told to Google in one go. */
  const markAll = async (some: MailThread[], as: Mark) => {
    const ids = new Set(some.map(t => t.id)), gone = !text && as === 'archive' && box.id === 'inbox'
    list.patch(items => (gone ? items.filter(x => !ids.has(x.id)) : items.map(x => (ids.has(x.id) ? { ...x, unread: as === 'unread' || (as !== 'read' && x.unread), labels: relabel(x.labels, as) } : x))))
    if (gone && openId && ids.has(openId)) go()
    await googleAct('gmail.mark', { threadIds: [...ids], as }, { still: true })
  }
  const binAll = async (some: MailThread[]) => {
    const ids = new Set(some.map(t => t.id))
    list.patch(items => items.filter(x => !ids.has(x.id)))
    if (openId && ids.has(openId)) go()
    await googleAct(inTrash ? 'gmail.untrash' : 'gmail.trash', { threadIds: [...ids] }, { still: true })
  }
  const refresh = () => { list.reload(); labels.reload() }, at = shown.findIndex(t => t.id === openId)
  // None open: down starts at the first.
  const beside = (t: MailThread | undefined) => !!t && (() => go(t.id))
  useCommands({ 'mail.next': beside(shown[at + 1]), 'mail.prev': beside(shown[at - 1]), 'mail.refresh': refresh })
  const ticks = useTicks<MailThread>({ items: shown, loading: !list.items && !list.error, idOf: t => t.id, noun: ['conversation', 'conversations'], anchor: listRef, actions: rows => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: mailFormats(), run: async (some, clear, as) => { if (await downloadMail(some.length === 1 ? some[0].subject || 'Conversation' : `Gmail ${todayIso()}`, some.map(t => t.id), as)) clear() } },
    ...(rows.some(t => t.unread) ? [{ id: 'read', label: 'Mark as read', icon: <MailOpen size={15} />, run: (some: MailThread[], clear: () => void) => { void markAll(some, 'read'); clear() } }]
      : [{ id: 'unread', label: 'Mark as unread', icon: <MailIcon size={15} />, run: (some: MailThread[], clear: () => void) => { void markAll(some, 'unread'); clear() } }]),
    ...(!inTrash && rows.some(t => t.labels.includes('INBOX')) ? [{ id: 'archive', label: 'Archive', icon: <Archive size={15} />, run: (some: MailThread[], clear: () => void) => { void markAll(some, 'archive'); clear() } }] : []),
    inTrash ? { id: 'restore', label: 'Take out of the trash', icon: <RotateCcw size={15} />, run: (some, clear) => { void binAll(some); clear() } }
      : { id: 'trash', label: 'Move to trash', icon: <Trash2 size={15} />, danger: true, run: (some, clear) => { void binAll(some); clear() } },
  ] })
  useEffect(() => ticks.clear(), [box.id, text]) // eslint-disable-line react-hooks/exhaustive-deps
  const labelOptions = [...own.filter(l => l.name.startsWith('DevFlow/')).map(l => ({ value: l.id, label: l.name.slice(8), group: 'Projects' })), ...own.filter(l => !l.name.startsWith('DevFlow/') && l.name !== 'DevFlow').map(l => ({ value: l.id, label: l.name, group: 'Labels' }))]
  const pickLabel = (!labels.data && !labels.error || labelOptions.length > 0) && <Ghost on={!labels.data} quiet><Select size="s" variant="ghost" icon={<Tag size={13} />} label="Label" prefix={own.some(l => l.id === boxId) ? undefined : 'Labels'} value={own.some(l => l.id === boxId) ? boxId : null} options={labelOptions} onChange={v => v && navigate(`google/gmail/${v}`)} /></Ghost>

  return (
    <Page title="Gmail" icon={MailIcon} meta={<AgentNote google={google} service="gmail" />}
      tabs={<div className="g-mail-tabs"><TabNav label="Mail" items={BOXES.map(b => ({ label: b.label, href: href(`google/gmail/${b.id}`), current: b.id === boxId }))} />{pickLabel}</div>}
      actions={<><Reload keys={keysNow('mail.refresh')} loading={list.loading} onClick={refresh} />
        {shown.length > 0 && <Menu label={text ? 'Download all mail this search finds' : `Download all mail in ${box.label}`} placement="bottom-end" items={MAIL_FORMATS()} onPick={as => void downloadMailbox(`Gmail ${text || box.label} ${todayIso()}`, { label: text ? undefined : box.google, text: text || undefined }, as)} trigger={p => <Button icon={<Download size={14} />} {...p}>Download all</Button>} />}<Button variant="primary" icon={<Pencil size={13} />} onClick={() => compose()}>Write</Button></>}>
      <div ref={listRef} className="g-mail" data-open={openId ? true : undefined}>
        <section className="g-mail-list" aria-label={text ? 'Search results' : box.label}>
          <div className="g-mail-find">{ticks.all}<SearchField size="s" value={query} onChange={setQuery} placeholder="Search mail, like from:ana newer_than:7d" aria-label="Search mail" /></div>
          {list.error && <Trouble error={list.error} service="gmail" retry={list.reload} />}
          <ScrollArea className="g-mail-scroll" focusable={false}>
            {(list.items || !list.error) && <Ghost on={!list.items}>{list.items && !list.items.length
              ? <EmptyState art={text ? 'search' : box.art ?? 'notes'} title={text ? `Nothing found for “${text}”` : box.empty}>{text ? 'Gmail’s own search words work here too: from:, subject:, has:attachment, older_than:1y.' : undefined}</EmptyState>
              : <ul>{(list.items ?? THREADS).map(t => <ThreadRow key={t.id} t={t} onTask={() => taskFrom(t)} projects={inProjects.get(t.id)} current={t.id === openId} inTrash={inTrash} box={ticks.box(t)} onOpen={() => go(t.id)} onMark={as => mark(t, as, as !== 'archive')} onBin={() => bin(t)} />)}</ul>}</Ghost>}
            {list.more && <div className="g-more"><Button size="s" loading={list.loading} onClick={list.more}>Show older mail</Button></div>}
          </ScrollArea>
        </section>
        <section className="g-mail-read" aria-label="Conversation">
          {openId ? <Conversation key={openId} id={openId} google={google} inTrash={inTrash} onBack={() => go()} onMark={mark} onBin={() => bin({ id: openId })} onWrite={compose} />
            : <EmptyState art="notes" title="No conversation open">Pick one on the left to read it here.</EmptyState>}
        </section>
      </div>
      {ticks.dock}
    </Page>
  )
}

function ThreadRow({ t, box, current, inTrash, projects = [], onOpen, onMark, onBin, onTask }: { t: MailThread; /** The box that ticks it. */ box: React.ReactNode; current: boolean; inTrash: boolean; projects?: Project[]; onOpen: () => void; onMark: (as: Mark) => void; onBin: () => void; onTask: () => void }) {
  const from = { kind: 'mail' as const, id: t.id, title: (t.subject || '(no subject)').slice(0, 300) }
  return (
    <li className="g-thread" data-unread={t.unread || undefined} data-current={current || undefined}>
      <button type="button" className="g-thread-open" aria-current={current || undefined} onClick={onOpen} aria-label={`${t.unread ? 'Unread. ' : ''}${t.people.join(', ')}: ${t.subject || '(no subject)'}`} />
      {box}
      <span className="g-thread-who">{t.people.join(', ')}{t.count > 1 && <span className="faint"> {t.count}</span>}
        {projects.map(p => <span key={p.id} className="g-thread-project" title={`In the project ${p.name}`}><ProjectMark project={p} />{p.name}</span>)}</span>
      <time dateTime={new Date(t.date).toISOString()}>{when(t.date)}</time>
      <span className="g-thread-subject">{t.draft && <em>Draft </em>}{t.subject || '(no subject)'}</span>
      <span className="g-thread-snippet">{t.snippet}</span>
      <span className="g-thread-acts">
        <Menu label="Download as" placement="bottom-end" items={mailFormats()} onPick={as => void downloadMail(t.subject || 'Conversation', [t.id], as)} trigger={p => <IconButton small label="Download" {...p}><Download size={14} /></IconButton>} />
        <IconButton small label="Add to project" onClick={() => void addToProjectOf(from)}><FolderPlus size={14} /></IconButton>
        <IconButton small label="Take notes" onClick={() => void takeNotesOn(from, () => ({ title: t.subject || '(no subject)', body: `**${t.people.join(', ')}, ${new Date(t.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}**\n\n> ${t.snippet}\n\n## Notes\n\n` }))}><NotebookPen size={14} /></IconButton>
        <IconButton small label="Make a task" onClick={onTask}><CheckSquare size={14} /></IconButton>
        {!inTrash && t.labels.includes('INBOX') && <IconButton small label="Archive" onClick={() => onMark('archive')}><Archive size={14} /></IconButton>}
        <IconButton small label={inTrash ? 'Take out of the trash' : 'Move to trash'} onClick={onBin}>{inTrash ? <RotateCcw size={14} /> : <Trash2 size={14} />}</IconButton>
        <IconButton small label={t.unread ? 'Mark as read' : 'Mark as unread'} onClick={() => onMark(t.unread ? 'read' : 'unread')}>{t.unread ? <MailOpen size={14} /> : <MailIcon size={14} />}</IconButton>
      </span>
      <IconButton small className="g-thread-star" label={t.starred ? 'Take the star off' : 'Star'} aria-pressed={t.starred} onClick={() => onMark(t.starred ? 'unstar' : 'star')}><Star size={14} fill={t.starred ? 'currentColor' : 'none'} /></IconButton>
    </li>
  )
}

const quoted = (m: Mail) => `\n\nOn ${m.date}, ${m.from} wrote:\n${(m.text ?? '').split(/\r?\n/).map(l => `> ${l}`).join('\n')}`
const again = (prefix: string, subject: string) => (new RegExp(`^${prefix}:`, 'i').test(subject) ? subject : `${prefix}: ${subject}`)

function Conversation({ id, google, inTrash, onBack, onClose, onMark, onBin, onWrite }: {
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
  const forward = (m: Mail) => onWrite({ subject: again('Fwd', m.subject), quote: `\n\n---------- Forwarded message ----------\nFrom: ${m.from}\nDate: ${m.date}\nSubject: ${m.subject}\nTo: ${m.to}\n\n${m.text ?? ''}`, note: m.files?.length ? 'The attachments aren’t sent along. Forward it from Gmail if they are needed.' : undefined })
  const editDraft = async (m: Mail) => {
    const draftId = await draftOf(m.id).catch(() => null)
    if (!draftId) return useUi.getState().toast({ text: 'This draft is gone: it was sent or deleted elsewhere.', tone: 'error' })
    if (m.files?.length) return useUi.getState().toast({ text: 'This draft has attachments, which DevFlow can’t keep. Finish it in Gmail.' })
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

/** Senders whose pictures load without asking, on this device. */
const TRUSTED = 'devflow-mail-pictures'
const trustedSenders = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(TRUSTED) ?? '[]')) } catch { return new Set<string>() } }
const trustSender = (s: string) => localStorage.setItem(TRUSTED, JSON.stringify([...trustedSenders().add(s)].slice(-500)))
/** Pictures in mail load like in Gmail unless turned off on this device. */
const PICTURES_OFF = 'devflow-mail-pictures-off'
const picturesOff = () => localStorage.getItem(PICTURES_OFF) === '1'

function Message({ m, startOpen }: { m: Mail; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  // Designed mail shows as it was sent; written mail in DevFlow's own type. Either can be switched.
  const [original, setOriginal] = useState(() => !!m.html && isDesigned(m.html))
  const sender = address(m.from).toLowerCase()
  const [pictures, setPictures] = useState(() => !picturesOff() || trustedSenders().has(sender))
  const page = useMemo(() => (open && original && m.html ? originalHtml(m.html, pictures) : ''), [open, original, m.html, pictures])
  const read = useMemo(() => (!open ? null : m.html ? readingHtml(m.html) : { html: textHtml(m.text ?? ''), pictures: 0 }), [open, m.html, m.text])
  const date = new Date(m.date)
  return (
    <article className="g-message" data-open={open || undefined}>
      <button type="button" className="g-message-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="g-face" aria-hidden="true">{senderName(m.from).slice(0, 1).toUpperCase()}</span>
        <span className="g-message-who"><strong>{senderName(m.from)}</strong>{open ? <span className="faint">{address(m.from) !== senderName(m.from) ? address(m.from) : ''}</span> : null}
          <span className="muted g-message-line">{open ? `to ${m.to.split(',').map(senderName).join(', ')}${m.cc ? `, cc ${m.cc.split(',').map(senderName).join(', ')}` : ''}` : m.snippet}</span></span>
        <time className="faint" title={m.date}>{Number.isNaN(date.getTime()) ? '' : when(date.getTime())}</time>
      </button>
      {open && read && <div className="g-message-body">
        {original && read.pictures > 0 && !pictures && <p className="g-pictures">
          <ImageOff size={14} aria-hidden="true" /><span>Pictures are off, so {senderName(m.from)} can’t tell you opened this.</span>
          <button type="button" className="link-btn" onClick={() => setPictures(true)}>Show pictures</button>
          <button type="button" className="link-btn" onClick={() => { trustSender(sender); setPictures(true) }}>Always from this sender</button>
          <button type="button" className="link-btn" onClick={() => { localStorage.removeItem(PICTURES_OFF); setPictures(true) }}>Always show pictures</button></p>}
        {original ? <div className="g-original-box"><PageFrame fit className="g-original" html={page} title={m.subject} /></div> : <div className="mail-read" dangerouslySetInnerHTML={{ __html: read.html || '<p>This message has no text.</p>' }} />}
        {m.html && <p className="g-look"><button type="button" className="link-btn" onClick={() => setOriginal(!original)}>{original ? 'Show as plain text' : 'Show as it was sent'}</button>
          {original && read.pictures > 0 && pictures && !trustedSenders().has(sender) && <button type="button" className="link-btn" onClick={() => { localStorage.setItem(PICTURES_OFF, '1'); setPictures(false) }}>Don’t load pictures</button>}
          {!original && read.pictures > 0 && <span className="faint">{read.pictures === 1 ? '1 picture' : `${read.pictures} pictures`} not loaded, so the sender can’t tell you opened it.</span>}</p>}
        {!!m.files?.length && <ul className="g-attached" aria-label="Attachments">{m.files.map(f => <Attachment key={f.id} mail={m} file={f} />)}
          {m.files.length > 1 && <li><Button size="s" variant="ghost" icon={<Download size={13} />} onClick={() => void saveAttachments(m, m.files!)}>Download all</Button></li>}</ul>}
      </div>}
    </article>
  )
}

const saveAttachments = (mail: Mail, files: MailFile[]) => downloadFiles(files.length === 1 ? files[0].name : `${mail.subject || 'Mail'} attachments`, () => {
  const out = new Bundle()
  for (const f of files) out.add('', safeName(f.name), () => mailFile(mail.id, f.id), f.mime, f.size)
  return out.files
})

function Attachment({ mail, file }: { mail: Mail; file: MailFile }) {
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    await saveAttachments(mail, [file])
    setBusy(false)
  }
  // Gmail gives an attachment a new id every time, so its name and size stand for it.
  const picture = isPicture(file.name, file.mime) && file.size <= MAX_PICTURE ? { id: `mail:${mail.id}:${file.name}:${file.size}`, read: async () => new Blob([await mailFile(mail.id, file.id) as BlobPart], { type: pictureType(file.name, file.mime) }) } : null
  return <li><Button size="s" icon={<Thumb className="small" picture={picture} icon={<Paperclip size={13} />} />} loading={busy} onClick={save} title={`Download ${file.name}`}><span className="g-name">{file.name}</span><span className="faint">&nbsp;{fileSize(file.size)}</span></Button></li>
}
