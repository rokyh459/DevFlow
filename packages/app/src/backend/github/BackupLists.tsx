import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { BackupConfig } from '@devflow/core/database/db'
import { ENTITY_META } from '@devflow/core/model/schemas'
import { github } from '@devflow/core/github/token'
import { pendingChanges, type Pending } from '@devflow/backend/github/sync/pending'
import { ago, plural, useNow } from '@devflow/kit/data/format'
import { placeHref, projectHref, useProjects } from '@devflow/kit/data/hooks'
import { inTime } from '@devflow/kit/workspace/syncNow'
import { href } from '@devflow/kit/routing/router'
import { SetGroup } from '@devflow/ui/SettingRows'

const SHOWN = 8
const WHAT: Record<Pending['what'], string> = { new: 'New', changed: 'Changed', trashed: 'Moved to the trash', deleted: 'Deleted for good' }
const linkTo = (p: Pending) => {
  if (p.what === 'deleted') return null
  if (p.what === 'trashed') return href('trash')
  if (p.type === 'task') return href(placeHref(p.projectId, 'tasks'), { task: p.id })
  if (p.type === 'note') return href(placeHref(p.projectId, 'notes'), { note: p.id })
  if (p.type === 'doc') return href(placeHref(p.projectId, 'docs', p.id))
  if (p.type === 'snippet') return href('snippets')
  if (p.type === 'request') return href('api', { request: p.id })
  if (p.type === 'collection') return href('api')
  if (p.type === 'routine' || p.type === 'habit') return href('routine/routines')
  if (p.type === 'day' || p.type === 'journal') return null
  if (p.type === 'status') return href('settings/statuses')
  return p.projectId ? href(projectHref(p.projectId, p.type === 'phase' || p.type === 'milestone' ? 'roadmap' : '')) : null
}

/** What goes with the next sync. Shown only while something waits. */
export function WaitingList({ waiting, nextAt }: { waiting: boolean; nextAt: number | null }) {
  const list = useLiveQuery(pendingChanges, [])
  const projects = useProjects() ?? []
  const now = useNow(30_000)
  if (!list || (!waiting && !list.length)) return null
  const when = nextAt === null ? '' : `sent ${inTime(nextAt, now)}`
  return (
    <SetGroup title={<>Waiting to be sent{list.length > 0 && <span className="count">{list.length}</span>}<span className="set-group-about">{when}</span></>}>
      <ul className="sync-list">
        {!list.length && <li><span>Activity, settings or sounds</span></li>}
        {list.slice(0, SHOWN).map(p => {
          const to = linkTo(p), project = p.type === 'project' ? undefined : projects.find(x => x.id === p.projectId)?.name
          return <li key={`${p.type}:${p.id}`}>
            <span className="sync-title">{to ? <a href={to}>{p.title}</a> : p.title} <span>{ENTITY_META[p.type].label}{project && ` · ${project}`}</span></span>
            <span className="sync-when">{WHAT[p.what]}{p.at && ` ${ago(p.at)}`}</span>
          </li>
        })}
        {list.length > SHOWN && <li><span>and {list.length - SHOWN} more</span></li>}
      </ul>
    </SetGroup>
  )
}

/** The last backups, from the repo itself, so those of other computers are there too. */
export function RecentBackups({ config }: { config: BackupConfig }) {
  const [commits, setCommits] = useState<{ sha: string; date: string; message: string; about: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useNow(30_000)
  const { owner, repo, branch, lastCommit } = config
  useEffect(() => {
    let live = true
    github().then(gh => gh.recentCommits({ owner, repo }, branch, SHOWN)).then(c => { if (live) { setCommits(c); setError(null) } }, e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [owner, repo, branch, lastCommit])
  const url = `https://github.com/${owner}/${repo}`
  const today = commits?.filter(c => new Date(c.date).toDateString() === new Date().toDateString()).length ?? 0
  return (
    <SetGroup title={<>Recent backups{today > 0 && <span className="set-group-about">{today === SHOWN ? `${SHOWN} or more` : plural(today, 'backup')} today</span>}</>}
      actions={<a className="link-btn" href={`${url}/commits/${branch}`} target="_blank" rel="noreferrer">All on GitHub</a>}>
      <ul className="sync-list">
        {!commits && <li><span>{error ? `Couldn’t be read: ${error}` : 'Reading from GitHub…'}</span></li>}
        {commits?.length === 0 && <li><span>{config.lastPushedAt ? 'No backups found.' : 'Nothing was sent yet.'}</span></li>}
        {commits?.map(c => <li key={c.sha}>
          <span className="sync-title"><a href={`${url}/commit/${c.sha}`} target="_blank" rel="noreferrer">{c.message.replace(/^DevFlow: /, '').replace(/^./, x => x.toUpperCase())}</a>{c.about && <> <span>{c.about}</span></>}</span>
          <time className="sync-when" dateTime={c.date} title={new Date(c.date).toLocaleString()}>{ago(c.date)}</time>
        </li>)}
      </ul>
    </SetGroup>
  )
}
