import React, { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRightLeft, Bell, Boxes, CheckSquare, CircleDot, Code2, FileText, Flag, Folder, FolderKanban, GitBranch, GitCommitHorizontal, GitPullRequest, Layers, Repeat, ShieldCheck, StickyNote, Tag, NotebookPen, GraduationCap } from 'lucide-react'
import { statusName } from '../../core/model/status'
import { isLive } from '../../core/model/plan'
import type { Doc, EntityType, Project } from '../../core/model/schemas'
import { searchRecords, type Searchable } from '../../core/query'
import { currentWorkspace } from '../../core/workspace/scope'
import { db } from '../../database/db'
import { shared } from '../../database/shared'
import { placeHref, projectHref } from '../../app/hooks'
import { navigate } from '../../app/router'
import { Thumb, docPicture } from '../../app/Thumb'
import { openWorkspace, useWorkspaces } from '../../app/workspace'
import { openNotification } from '../notifications/Notifications'
import { openSnippet } from '../snippets/Snippets'
import { isWritten } from '../../core/routine/insights'
import { openHistory, openRoutine } from '../routine/forms'
import { dayText } from '../routine/shared'
import { StoreMark } from '../docs/StoreMark'
import type { Found } from './online'
import { cachedLibrary } from '../../core/skills/library'
import { connectedRepos } from '../../core/skills/prefs'
import { skillPath } from '../skills/shared'

/** Something on this device, with what it is found by. `at`: when it last changed, for the ones offered before anything is typed. */
export interface Entry extends Found, Pick<Searchable, 'keys'> { at?: string }

const ICON: Partial<Record<EntityType, React.ReactNode>> = {
  project: <FolderKanban size={15} />, task: <CheckSquare size={15} />, milestone: <Flag size={15} />, phase: <Layers size={15} />, folder: <Folder size={15} />, doc: <FileText size={15} />, note: <StickyNote size={15} />, snippet: <Code2 size={15} />,
}
const GROUP: Partial<Record<EntityType, string>> = { project: 'Projects', task: 'Tasks', milestone: 'Milestones', phase: 'Phases', folder: 'Folders', doc: 'Docs', note: 'Notes', snippet: 'Snippets' }

/** Everything in this workspace that can be found without asking anyone. Undefined until it has been read. */
export function useLocal(): { entries: Entry[]; projects: Project[] } | undefined {
  const records = useLiveQuery(async () => {
    const [all, statuses, snapshots, approvals] = await Promise.all([searchRecords(), db.statuses.toArray(), db.repoCache.toArray(), db.approvals.where('status').equals('waiting').toArray()])
    const projects = all.flatMap(r => (r.type === 'project' ? [r.row as Project] : [])), byId = new Map(projects.map(p => [p.id, p]))
    const titles = new Map(all.map(r => [r.id, r.title]))
    const where = (id: string | null) => (id && byId.get(id)?.name) || 'Unsorted'
    // What belongs to a project in Trash can't be opened.
    const entries: Entry[] = all.filter(r => GROUP[r.type] && (!r.projectId || byId.has(r.projectId))).map(({ type, id, title, projectId, key, keys, body, updatedAt, row }) => {
      const base = { id, label: title, keys, body, icon: ICON[type], group: GROUP[type]!, at: updatedAt }
      switch (type) {
        case 'project': return { ...base, hint: row.repo ?? row.key, open: () => navigate(projectHref(id)) }
        case 'task': return { ...base, hint: [key ?? where(projectId), statusName(row as any, statuses)].join(' · '), open: () => navigate(projectId ? projectHref(projectId, 'tasks') : 'inbox', { task: id }) }
        case 'milestone': return { ...base, hint: where(projectId), open: () => navigate(projectHref(projectId!, 'roadmap'), { milestone: id }) }
        case 'phase': return { ...base, hint: where(projectId), at: undefined, open: () => navigate(projectHref(projectId!, 'roadmap')) }
        case 'folder': return { ...base, hint: where(projectId), at: undefined, open: () => navigate(projectHref(projectId!, 'docs'), { folder: id }) }
        case 'doc': return { ...base, icon: <Thumb className="small" picture={docPicture(row as Doc)} icon={base.icon} />, mark: <StoreMark doc={row as Doc} size={12} />, hint: where(projectId), open: () => navigate(placeHref(projectId, 'docs', id)) }
        case 'snippet': return { ...base, keys: [row.language], hint: row.language, open: () => openSnippet(row) }
        default: {
          const handoff = row.kind === 'handoff'
          return {
            ...base, icon: handoff ? <ArrowRightLeft size={15} /> : base.icon, label: handoff ? `Handoff: ${(row.taskId && titles.get(row.taskId)) || 'the whole project'}` : row.title || row.body.trim().split('\n')[0].replace(/^[#>*\-\s]+|[*`]+/g, '').slice(0, 90) || 'Note', hint: where(projectId),
            open: () => navigate(placeHref(projectId, handoff && projectId ? 'handoff' : row.taskId ? 'tasks' : 'notes'), { note: id }),
          }
        }
      }
    })
    const repos = new Map(snapshots.map(s => [s.repo.toLowerCase(), s]))
    for (const p of projects) {
      const s = p.repo && repos.get(p.repo.toLowerCase())
      if (!s) continue
      const at = projectHref(p, 'github'), repo = s.repo.toLowerCase(), add = (e: Omit<Entry, 'hint' | 'open'> & { hint?: string }, params: Record<string, string>) => entries.push({ hint: p.name, ...e, open: () => navigate(at, params) })
      for (const i of s.issues) add({ id: `gh-${repo}#${i.number}`, label: i.title, body: i.body, keys: [`#${i.number}`, ...i.labels.map(l => l.name)], hint: `${p.name} #${i.number}`, icon: <CircleDot size={15} />, group: 'Issues' }, { show: 'issues', issue: String(i.number) })
      for (const i of s.pulls) add({ id: `gh-${repo}#${i.number}`, label: i.title, body: `${i.body} ${i.head}`, keys: [`#${i.number}`], hint: `${p.name} #${i.number}`, icon: <GitPullRequest size={15} />, group: 'Pull requests' }, { show: 'pulls', pr: String(i.number) })
      for (const b of s.branches) add({ id: `gh-${repo}/branch/${b.name}`, label: b.name, icon: <GitBranch size={15} />, group: 'Branches' }, { show: 'branches' })
      for (const c of s.commits) add({ id: `gh-${repo}/commit/${c.sha}`, label: c.message.split('\n')[0], body: c.message, keys: [c.sha, c.sha.slice(0, 7)], hint: `${p.name} · ${c.sha.slice(0, 7)}`, icon: <GitCommitHorizontal size={15} />, group: 'Commits' }, { show: 'commits', commit: c.sha })
      for (const r of s.details?.releases ?? []) add({ id: `gh-${repo}/release/${r.tag}`, label: r.name || r.tag, keys: [r.tag], icon: <Tag size={15} />, group: 'Releases' }, { show: 'releases', release: r.tag })
    }
    // Agents search the same records, so these aren't among them.
    const [routines, habits, journals] = await Promise.all([db.routines.toArray(), db.habits.toArray(), db.journals.toArray()]), names = new Map(routines.map(r => [r.id, r.title]))
    for (const r of routines.filter(isLive)) entries.push({ id: r.id, label: r.title, keys: ['routine'], icon: <Repeat size={15} />, group: 'Routines', open: () => openRoutine(r) })
    for (const h of habits.filter(isLive)) entries.push({ id: h.id, label: h.title, keys: ['habit'], hint: h.routineId ? names.get(h.routineId) : undefined, icon: <Repeat size={15} />, group: 'Habits', open: () => openHistory(h.id) })
    for (const j of journals.filter(j => isLive(j) && isWritten(j))) entries.push({ id: j.id, label: `Journal, ${j.kind === 'week' ? 'week of ' : ''}${dayText(j.date)}`, body: [j.body, ...j.answers.map(a => a.answer)].join(' '), keys: ['journal'], icon: <NotebookPen size={15} />, group: 'Journal', open: () => navigate(`routine/journal?day=${j.date}${j.kind === 'week' ? '&kind=week' : ''}`) })
    // Of the connected skills repos, as they were read last.
    const libraries = await Promise.all((await connectedRepos()).map(r => cachedLibrary(r.fullName, r.branch)))
    for (const lib of libraries) for (const s of lib?.skills ?? []) entries.push({ id: `skill-${lib!.repo}:${s.name}`, label: s.name, body: s.description, keys: ['skill'], hint: lib!.repo, icon: <GraduationCap size={15} />, group: 'Skills', open: () => navigate(skillPath(lib!.repo, s.name)) })
    for (const a of approvals) entries.push({ id: `approval-${a.id}`, label: a.items[0]?.title ?? 'Approval', hint: `${a.agent} waits`, body: a.items.map(i => i.title).join(' '), icon: <ShieldCheck size={15} />, group: 'Approvals', open: () => navigate('approvals') })
    return { entries, projects: projects.filter(isLive) }
  }, [])
  const news = useLiveQuery(async () => (await shared.notifications.where('workspaceIds').equals(currentWorkspace()).toArray()).filter(n => !n.hidden).sort((a, b) => b.at.localeCompare(a.at)), [])
  const workspaces = useWorkspaces()
  // The same list until something in it changes: what is typed is looked for in all of it.
  return useMemo(() => records && {
    projects: records.projects,
    entries: [
      ...records.entries,
      ...(news ?? []).map((n): Entry => ({ id: `news-${n.id}`, label: n.title, body: n.body, icon: <Bell size={15} />, group: 'Notifications', open: () => openNotification(n) })),
      ...(workspaces ?? []).filter(w => w.id !== currentWorkspace()).map((w): Entry => ({ id: `workspace-${w.id}`, label: w.name, keys: ['workspace'], hint: 'Switch to it', icon: <Boxes size={15} />, group: 'Workspaces', open: () => void openWorkspace(w.id) })),
    ],
  }, [records, news, workspaces])
}
