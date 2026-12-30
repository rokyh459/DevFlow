import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useMemo, useState } from 'react'
import { repoOf } from '@devflow/core/github/repoOf'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRightLeft, Bell, Boxes, CheckSquare, FileText, Flag, Folder, FolderKanban, Layers, ShieldCheck, StickyNote, } from 'lucide-react'
import { statusName } from '@devflow/core/model/status'
import { isLive } from '@devflow/core/model/plan'
import type { Doc, EntityType, Project, Task } from '@devflow/core/model/schemas'
import { searchRecords } from '@devflow/core/query'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import { shared } from '@devflow/core/database/shared'
import { placeHref, projectHref } from '@devflow/kit/data/hooks'
import { navigate } from '@devflow/kit/routing/router'
import { Thumb, docPicture } from '@devflow/kit/layout/Thumb'
import { openWorkspace, useWorkspaces } from '@devflow/kit/workspace/workspace'
import { openNotification } from '@devflow/kit/routing/openNotification'
import { every } from '@devflow/kit/registry/registry'
import { StoreMark } from '@devflow/kit/files/StoreMark'
import type { Entry } from '@devflow/kit/registry/search'

const ICON: Partial<Record<EntityType, React.ReactNode>> = {
  project: <FolderKanban size={15} />, task: <CheckSquare size={15} />, milestone: <Flag size={15} />, phase: <Layers size={15} />, folder: <Folder size={15} />, doc: <FileText size={15} />, note: <StickyNote size={15} />,
}
const GROUP: Partial<Record<EntityType, string>> = { project: 'Projects', task: 'Tasks', milestone: 'Milestones', phase: 'Phases', folder: 'Folders', doc: 'Docs', note: 'Notes' }

/** Everything in this workspace that can be found without asking anyone. Undefined until it has been read. */
export function useLocal(): { entries: Entry[]; projects: Project[] } | undefined {
  // What modules add. Their code is fetched before anything is read, so the reading can be followed.
  const [theirs, setTheirs] = useState<(() => Promise<Entry[]>)[]>()
  useEffect(() => { void Promise.all(every('search').map(s => s.load().catch(() => async () => []))).then(setTheirs) }, [])
  const records = useLiveQuery(async () => {
    if (!theirs) return undefined
    const [all, statuses, approvals] = await Promise.all([searchRecords(Object.keys(GROUP) as EntityType[]), db.statuses.toArray(), db.approvals.where('status').equals('waiting').toArray()])
    const projects = all.flatMap(r => (r.type === 'project' ? [r.row as Project] : [])), byId = new Map(projects.map(p => [p.id, p]))
    const titles = new Map(all.map(r => [r.id, r.title]))
    const where = (id: string | null) => (id && byId.get(id)?.name) || (isOn('projects') ? 'Unsorted' : '')
    // What belongs to a project in Trash can't be opened.
    const entries: Entry[] = all.filter(r => (!r.projectId || byId.has(r.projectId))).map(({ type, id, title, projectId, key, keys, body, updatedAt, row }) => {
      const base = { id, label: title, keys, body, icon: ICON[type], group: GROUP[type]!, at: updatedAt }
      switch (type) {
        case 'project': return { ...base, hint: repoOf(row as Project) ?? row.key, open: () => navigate(projectHref(id)) }
        case 'task': return { ...base, hint: [key ?? where(projectId), statusName(row as Task, statuses)].join(' · '), open: () => navigate(projectId ? projectHref(projectId, 'tasks') : 'inbox', { task: id }) }
        case 'milestone': return { ...base, hint: where(projectId), open: () => navigate(projectHref(projectId!, 'roadmap'), { milestone: id }) }
        case 'phase': return { ...base, hint: where(projectId), at: undefined, open: () => navigate(projectHref(projectId!, 'roadmap')) }
        case 'folder': return { ...base, hint: where(projectId), at: undefined, open: () => navigate(projectHref(projectId!, 'docs'), { folder: id }) }
        case 'doc': return { ...base, icon: <Thumb className="small" picture={docPicture(row as Doc)} icon={base.icon} />, mark: <StoreMark doc={row as Doc} size={12} />, hint: where(projectId), open: () => navigate(placeHref(projectId, 'docs', id)) }
        default: {
          const handoff = row.kind === 'handoff'
          return {
            ...base, icon: handoff ? <ArrowRightLeft size={15} /> : base.icon, label: handoff ? `Handoff: ${(row.taskId && titles.get(row.taskId)) || 'the whole project'}` : row.title || (row.body ?? '').trim().split('\n')[0].replace(/^[#>*\-\s]+|[*`]+/g, '').slice(0, 90) || 'Note', hint: where(projectId),
            open: () => navigate(placeHref(projectId, handoff && projectId ? 'handoff' : row.taskId ? 'tasks' : 'notes'), { note: id }),
          }
        }
      }
    })
    for (const read of theirs) entries.push(...await read())
    for (const a of approvals) entries.push({ id: `approval-${a.id}`, label: a.items[0]?.title ?? 'Approval', hint: `${a.agent} waits`, body: a.items.map(i => i.title).join(' '), icon: <ShieldCheck size={15} />, group: 'Approvals', open: () => navigate('approvals') })
    return { entries, projects: projects.filter(isLive) }
  }, [theirs])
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
