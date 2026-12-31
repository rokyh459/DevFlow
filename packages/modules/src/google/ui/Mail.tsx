import React, { useEffect, useRef, useState } from 'react'
import { Archive, CheckSquare, Download, FolderPlus, Mail as MailIcon, MailOpen, NotebookPen, Pencil, RotateCcw, Star, Tag, Trash2 } from 'lucide-react'
import { mailLabels, mailThreads, type MailThread } from '@devflow/core/google/api'
import type { GoogleAccount } from '@devflow/core/google/auth'
import { downloadMail, downloadMailbox } from '@devflow/kit/downloads/downloads'
import { MAIL_FORMATS, mailFormats } from '@devflow/kit/downloads/formats'
import { todayIso } from '@devflow/kit/data/format'
import { googleAct, useGoogleData, useGooglePages } from '@devflow/kit/google/google'
import { href, navigate, setParam, useRoute } from '@devflow/kit/routing/router'
import { keysNow, useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { Page } from '@devflow/kit/layout/Page'
import { ProjectMark } from '@devflow/kit/forms/options'
import type { Project } from '@devflow/core/model/schemas'
import { Button, EmptyState, Ghost, IconButton, Menu, ScrollArea, SearchField, Select, TabNav, useTicks } from '@devflow/ui'
import { compose } from './Compose'
import { AgentNote, Reload } from './Google'
import { Trouble } from '@devflow/kit/google/connect'
import { makeTask, addToProjectOf, takeNotesOn, useInProjects } from './links-ui'
import { THREADS } from './samples'
import { isOn } from '@devflow/core/modules/flags'
import { BOXES, type Mark, relabel, when } from './mail/marks'
import { Conversation } from './mail/Conversation'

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
              ? <EmptyState art={text ? 'search' : box.art ?? 'notes'} title={text ? `Nothing found for “${text}”` : box.empty}>{text ? 'Gmail search words work too, like from: and has:attachment.' : undefined}</EmptyState>
              : <ul>{(list.items ?? THREADS).map(t => <ThreadRow key={t.id} t={t} onTask={() => taskFrom(t)} projects={inProjects.get(t.id)} current={t.id === openId} inTrash={inTrash} box={ticks.box(t)} onOpen={() => go(t.id)} onMark={as => mark(t, as, as !== 'archive')} onBin={() => bin(t)} />)}</ul>}</Ghost>}
            {list.more && <div className="g-more"><Button size="s" loading={list.loading} onClick={list.more}>Show older mail</Button></div>}
          </ScrollArea>
        </section>
        <section className="g-mail-read" aria-label="Conversation">
          {openId ? <Conversation key={openId} id={openId} google={google} inTrash={inTrash} onBack={() => go()} onMark={mark} onBin={() => bin({ id: openId })} onWrite={compose} />
            : <EmptyState art="notes" title="No conversation open">Pick one to read it.</EmptyState>}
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
        {isOn('projects') && <IconButton small label="Add to project" onClick={() => void addToProjectOf(from)}><FolderPlus size={14} /></IconButton>}
        {isOn('notes') && <IconButton small label="Take notes" onClick={() => void takeNotesOn(from, () => ({ title: t.subject || '(no subject)', body: `**${t.people.join(', ')}, ${new Date(t.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}**\n\n> ${t.snippet}\n\n## Notes\n\n` }))}><NotebookPen size={14} /></IconButton>}
        <IconButton small label="Make a task" onClick={onTask}><CheckSquare size={14} /></IconButton>
        {!inTrash && t.labels.includes('INBOX') && <IconButton small label="Archive" onClick={() => onMark('archive')}><Archive size={14} /></IconButton>}
        <IconButton small label={inTrash ? 'Take out of the trash' : 'Move to trash'} onClick={onBin}>{inTrash ? <RotateCcw size={14} /> : <Trash2 size={14} />}</IconButton>
        <IconButton small label={t.unread ? 'Mark as read' : 'Mark as unread'} onClick={() => onMark(t.unread ? 'read' : 'unread')}>{t.unread ? <MailOpen size={14} /> : <MailIcon size={14} />}</IconButton>
      </span>
      <IconButton small className="g-thread-star" label={t.starred ? 'Take the star off' : 'Star'} aria-pressed={t.starred} onClick={() => onMark(t.starred ? 'unstar' : 'star')}><Star size={14} fill={t.starred ? 'currentColor' : 'none'} /></IconButton>
    </li>
  )
}
