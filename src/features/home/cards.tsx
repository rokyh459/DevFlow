import React, { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, CheckSquare, CircleDot, Code2, FileText, Flag, FolderKanban, Github, GitPullRequest, History, Mail, StickyNote, Video, Repeat, type LucideIcon } from 'lucide-react'
import { db } from '../../database/db'
import { startOf } from '../../core/google/links'
import { isClosed, progressOf } from '../../core/model/plan'
import type { RepoSnapshot } from '../../core/github/repo'
import type { Activity, Project, Task } from '../../core/model/schemas'
import { ProjectMark } from '../../app/Shell'
import { onPhone } from '../../app/surface'
import { ago, plural } from '../../app/format'
import { projectHref } from '../../app/hooks'
import { href, setParams } from '../../app/router'
import { ButtonLink, Card, CardHeader, Pill, Paged } from '../../ui'
import { time } from '../google/calendar-time'
import type { Today } from '../google/Today'
import { activityLines, whatOf } from './activity'

const ROWS = 10
/** A list on Home, in the same card as the charts: the title inside, the rows lined up with it. A long one has pages. */
export function ListCard({ title, count, noun = ['item', 'items'], all, actions, children }: {
  title: string; count?: number; noun?: readonly [string, string]; all?: { label: string; href: string }
  /** Buttons at the end of its title. */
  actions?: ReactNode; children: ReactNode
}) {
  const rows = Children.toArray(children)
  return (
    <Card className="home-list">
      <CardHeader title={<>{title}{count !== undefined && <span className="home-count">{count}</span>}</>}
        actions={actions ?? (all && <ButtonLink size="s" variant="quiet" href={all.href}>{all.label}</ButtonLink>)} />
      {rows.length > ROWS ? <Paged items={rows} size={ROWS} noun={noun} label={`Pages of ${title}`}>{page => <div className="rows">{page}</div>}</Paged> : <div className="rows">{children}</div>}
    </Card>
  )
}

const FEW = 5
/** How many lines a feed asks for: it shows as many as there is room for. */
export const FEED = 20
/**
 * What happened, at the end of a column: as many lines as the column has room for, so it ends where the one beside it does.
 * On one column, a few.
 */
export function FeedCard({ title, all, children }: { title: string; all?: { label: string; href: string }; children: ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null), [fits, setFits] = useState(FEW)
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const row = el.firstElementChild
      if (!row) return
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0
      setFits(Math.max(FEW, Math.floor((el.clientHeight + gap + 1) / (parseFloat(getComputedStyle(row).minHeight) + gap))))
    }
    const sizes = new ResizeObserver(measure)
    measure(); sizes.observe(el)
    return () => sizes.disconnect()
  }, [])
  return (
    <Card className="home-list home-feed" style={{ '--least': Math.min(FEW, children.length), '--most': children.length } as React.CSSProperties}>
      <CardHeader title={title} actions={all && <ButtonLink size="s" variant="quiet" href={all.href}>{all.label}</ButtonLink>} />
      <div ref={ref} className="rows">{children.slice(0, fits)}</div>
    </Card>
  )
}

/** One thing in such a list: a sign, what it is with a line under it, and one fact on the right. */
export function ListItem({ sign, tone, color, title, sub, end, label, to, onOpen }: {
  sign: ReactNode; tone?: 'red' | 'amber' | 'accent'; color?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; label?: string; to?: string; onOpen?: () => void
}) {
  return (
    <div className="row home-item">
      {to ? <a className="row-open" href={to} aria-label={label} /> : onOpen && <button type="button" className="row-open" aria-label={label} onClick={onOpen} />}
      <span className="key-icon home-sign" data-tone={tone} style={color ? { '--sign': color } as React.CSSProperties : undefined} aria-hidden="true">{sign}</span>
      <div className="home-what"><span>{title}</span>{sub && <span>{sub}</span>}</div>
      {end && <div className="home-end">{end}</div>}
    </div>
  )
}

const WEB = /^https?:\/\/\S+$/i
const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }

export interface Due { task: Task; label: string; late: boolean; open: string }
/** The day: meetings, what is due, unread mail. */
export function TodayCard({ today, due }: { today: Today | null; due: Due[] }) {
  const events = today?.events ?? []
  if (!events.length && !due.length && !today?.unread) return null
  return (
    <ListCard title={today?.tomorrow && !due.length && !today.unread ? 'Tomorrow' : 'Today'} all={events.length > 6 ? { label: `${events.length - 6} more`, href: href('google/calendar', { view: 'list' }) } : undefined}>
      {events.slice(0, 6).map(e => {
        const start = new Date(startOf(e)), title = e.summary || '(no title)', place = e.location?.trim()
        const join = e.hangoutLink ?? (place && WEB.test(place) ? place : undefined)
        const when = !e.start.dateTime ? 'All day' : Date.now() >= start.getTime() ? <b>Now</b> : time(start)
        return <ListItem key={`${e.calendarId}${e.id}`} sign={<CalendarDays size={16} />} color={e.color} title={title} sub={place ? (WEB.test(place) ? hostOf(place) : place) : e.end.dateTime && `Until ${time(new Date(e.end.dateTime))}`}
          label={`Open ${title}`} onOpen={() => setParams({ event: e.id, cal: e.calendarId })}
          end={<>{join && <ButtonLink size="s" href={join} target="_blank" rel="noreferrer" icon={<Video size={13} />} aria-label={`Join ${title}`}>Join</ButtonLink>}<span>{today?.tomorrow && 'Tomorrow '}{when}</span></>} />
      })}
      {due.map(({ task, label, late, open }) => <ListItem key={task.id} sign={<CheckSquare size={16} />} tone={late ? 'red' : 'amber'} title={task.title} sub={label} label={`Open ${task.title}`} to={open}
        end={<Pill tone={late ? 'red' : 'amber'}>{late ? 'Late' : 'Due today'}</Pill>} />)}
      {!!today?.unread && <ListItem sign={<Mail size={16} />} title={plural(today.unread, 'unread email')} sub={today.mail.map(m => m.subject || '(no subject)').join(' · ')} label="Open the inbox" to={href('google/gmail/inbox')} />}
    </ListCard>
  )
}

/** A project with how far along it is. */
export function ProjectItem({ project: p, tasks, repo }: { project: Project; tasks: Task[]; repo?: RepoSnapshot }) {
  const own = tasks.filter(t => t.projectId === p.id), { percent } = progressOf(own)
  const open = own.filter(t => !isClosed(t)), doing = open.filter(t => t.status === 'In Progress' || t.status === 'In Review').length
  return (
    <div className="row home-project">
      <a className="row-open" href={href(projectHref(p))} aria-label={`Open ${p.name}${own.length ? `, ${percent}% done` : ''}`} />
      <ProjectMark project={p} size="m" />
      <div className="home-what"><span>{p.name}</span><span>{!own.length ? 'No tasks yet' : open.length ? [`${open.length} open`, doing > 0 && `${doing} in progress`].filter(Boolean).join(' · ') : 'All done'}</span></div>
      {repo && <span className="home-end" title={`${plural(repo.openPulls, 'open pull request')}, ${plural(repo.openIssues, 'open issue')}`}>
        <span className="link-mark"><GitPullRequest size={13} aria-hidden="true" />{repo.openPulls}<span className="visually-hidden"> open pull requests</span></span>
        <span className="link-mark"><CircleDot size={13} aria-hidden="true" />{repo.openIssues}<span className="visually-hidden"> open issues</span></span></span>}
      {own.length > 0 && <><b>{percent}%</b><span className="home-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span></>}
    </div>
  )
}

/** Every active project. */
export function ProjectsCard({ projects, tasks, repos }: { projects: Project[]; tasks: Task[]; repos: RepoSnapshot[] }) {
  return (
    <ListCard title="Projects" all={{ label: 'All projects', href: href('projects') }}>
      {projects.slice(0, 6).map(p => <ProjectItem key={p.id} project={p} tasks={tasks} repo={p.repo ? repos.find(r => r.repo.toLowerCase() === p.repo!.toLowerCase()) : undefined} />)}
    </ListCard>
  )
}

const SIGN: Record<string, LucideIcon> = { task: CheckSquare, milestone: Flag, phase: Flag, note: StickyNote, doc: FileText, snippet: Code2, project: FolderKanban, routine: Repeat, habit: Repeat }
const signOf = (a: Activity) => (a.via === 'github' || a.action.startsWith('repo:') ? Github : SIGN[a.action.split('.')[0]] ?? SIGN[a.targets[0]?.type] ?? History)

/** What changed last. Reads more than it shows, because the same change many times over is one line. */
export function ActivityCard({ projects }: { projects: Project[] }) {
  const recent = useLiveQuery(() => db.activity.orderBy('at').reverse().limit(120).toArray(), [])
  if (!recent?.length) return null
  return (
    <FeedCard title="Recent activity" all={onPhone() ? undefined : { label: 'All activity', href: href('activity') }}>
      {activityLines(recent, FEED).map(line => {
        const { entry: a, titles } = line
        const by = a.via === 'agent' ? a.actor ?? 'Agent' : a.via === 'github' ? 'GitHub' : a.via === 'repo' || a.via === 'system' ? 'Backup' : null
        const where = projects.find(p => p.id === a.projectId)?.name
        const what = whatOf(line)
        return <ListItem key={a.id} sign={React.createElement(signOf(a), { size: 16 })} title={titles.length ? titles.join(', ') : what} sub={[titles.length > 0 && what, where !== titles[0] && where, by && `by ${by}`].filter(Boolean).join(' · ')}
          end={<time dateTime={a.at} title={new Date(a.at).toLocaleString()}>{ago(a.at)}</time>} />
      })}
    </FeedCard>
  )
}
