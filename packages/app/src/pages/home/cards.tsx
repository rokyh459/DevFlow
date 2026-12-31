import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, CheckSquare, Code2, FileText, Flag, FolderKanban, Github, History, Mail, StickyNote, Video, Repeat, type LucideIcon } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { startOf } from '@devflow/core/google/links'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Activity, Project, Task } from '@devflow/core/model/schemas'
import { onPhone } from '@devflow/kit/routing/surface'
import { ago, plural } from '@devflow/kit/data/format'
import { href, setParams } from '@devflow/kit/routing/router'
import { ButtonLink, Pill } from '@devflow/ui'
import { time } from '@devflow/kit/calendar/time'
import type { Today } from '@devflow/kit/calendar/today'
import { FEED, FeedCard, ListCard, ListItem } from '@devflow/kit/layout/lists'
import { ProjectItem } from '@devflow/kit/projects/ProjectItem'
import { activityLines, whatOf } from './activity'

const WEB = /^https?:\/\/\S+$/i
const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }

/** The day as Google has it: meetings and unread mail. */
export function TodayCard({ today }: { today: Today | null }) {
  const events = today?.events ?? []
  if (!events.length && !today?.unread) return null
  return (
    <ListCard title={today?.tomorrow && !today.unread ? 'Tomorrow' : 'Today'} all={events.length > 6 ? { label: `${events.length - 6} more`, href: href('google/calendar', { view: 'list' }) } : undefined}>
      {events.slice(0, 6).map(e => {
        const start = new Date(startOf(e)), title = e.summary || '(no title)', place = e.location?.trim()
        const join = e.hangoutLink ?? (place && WEB.test(place) ? place : undefined)
        const when = !e.start.dateTime ? 'All day' : Date.now() >= start.getTime() ? <b>Now</b> : time(start)
        return <ListItem key={`${e.calendarId}${e.id}`} sign={<CalendarDays size={16} />} color={e.color} title={title} sub={place ? (WEB.test(place) ? hostOf(place) : place) : e.end.dateTime && `Until ${time(new Date(e.end.dateTime))}`}
          label={`Open ${title}`} onOpen={() => setParams({ event: e.id, cal: e.calendarId })}
          end={<>{join && <ButtonLink size="s" href={join} target="_blank" rel="noreferrer" icon={<Video size={13} />} aria-label={`Join ${title}`}>Join</ButtonLink>}<span>{today?.tomorrow && 'Tomorrow '}{when}</span></>} />
      })}
      {!!today?.unread && <ListItem sign={<Mail size={16} />} title={plural(today.unread, 'unread email')} sub={today.mail.map(m => m.subject || '(no subject)').join(' · ')} label="Open the inbox" to={href('google/gmail/inbox')} />}
    </ListCard>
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
