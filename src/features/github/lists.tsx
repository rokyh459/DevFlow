import React, { useMemo } from 'react'
import { ArrowLeftRight, Copy, ExternalLink, FolderTree, GitBranch, GitCommitHorizontal, GitPullRequest, List, MoreHorizontal, Pencil, Plus, Rocket, Tag, Trash2 } from 'lucide-react'
import type { Release } from '../../core/github/details'
import { branchesPage, issuesPage, pullsPage, readKey, releasesPage, tags as readTags, type Tag as TagItem } from '../../core/github/reads'
import type { Branch, Issue, Pull, RepoSnapshot } from '../../core/github/repo'
import type { Project, Task } from '../../core/model/schemas'
import { ago, plural } from '../../app/format'
import { repoAct } from '../../app/hooks'
import { useUi } from '../../app/state'
import { confirmAction, openForm } from '../../app/FormDialog'
import { setParam, setParams, useRoute } from '../../app/router'
import { Button, DataTable, Ghost, IconButton, Menu, Pill, Segmented, pageViewKey, type CardTone, type TableColumn, type TableFilter, TickRow, type ArtName } from '../../ui'
import { newBranch, newRelease, newTag } from './details'
import { newPull } from './NewPull'
import { useMorePages, usePages } from './useRead'
import { TAGS } from './samples'
import { BranchRow, ChecksMark, IssueIcon, IssueRow, linkedTasks, PullIcon, PullRow, ReleasePill, ReleaseRow, REVIEW } from './rows'

/* The full lists of the GitHub tab: each as rows, a table or cards, with its own filters. */

interface ListProps<T> {
  id: string; projectId: string; noun: readonly [string, string]; items: T[]; columns: TableColumn<T>[]; filters: TableFilter<T>[]; rowId: (item: T) => string
  row: (item: T) => React.ReactNode; open: (item: T) => void; actions?: React.ReactNode; icon: (item: T) => { icon: React.ReactNode; tone?: CardTone }
  /** GitHub has more than these: the pager reads the next page when it's needed. */
  more?: { load: () => void; loading: boolean; failed?: boolean } | null
  pageKey?: string
  rowActions?: (item: T) => React.ReactNode
  /** Before the actions: a switch that picks what the list holds (open / closed). */
  lead?: React.ReactNode
  empty?: { art: ArtName; title: string; body: string; action?: React.ReactNode }
}
export function GhList<T>({ id, projectId, noun, items, columns, filters, rowId, row, open, actions, icon, more, pageKey, rowActions, lead, empty }: ListProps<T>) {
  return <DataTable label={noun[1]} noun={noun} data={items} columns={columns} filters={filters} getRowId={rowId} searchPlaceholder={`Find ${noun[1]}…`} persistKey={pageViewKey(`github-${id}`, projectId)}
    actions={actions} empty={empty} lead={lead} more={more} pageKey={pageKey} rowActions={rowActions} table={false} cards={false}
    cardIcon={icon} defaultView="list" defaultState={{ pageSize: 25 }} onRowOpen={open}
    views={[{ id: 'list', label: 'List', icon: <List size={14} />, paged: true, render: (shown, { tick }) => <div className="rows">{shown.map(x => <TickRow key={rowId(x)} box={tick(x)}>{row(x)}</TickRow>)}</div> }]} />
}

type Shown = 'open' | 'closed' | 'all'
/** Open, closed or all: kept in the address as `state`, open by default. */
function useShown(): [Shown, (counts: Record<Shown, number>) => React.ReactNode] {
  const shown = (useRoute().params.get('state') as Shown) || 'open'
  const control = (counts: Record<Shown, number>) => <Segmented<Shown> size="s" label="Show" value={shown} onChange={v => setParam('state', v === 'open' ? null : v)} options={[
    { value: 'open', label: <>Open<span className="tab-count">{counts.open}</span></> },
    { value: 'closed', label: <>Closed<span className="tab-count">{counts.closed}</span></> },
    { value: 'all', label: 'All' },
  ]} />
  return [shown, control]
}

/** Not a login GitHub allows, so nobody has it. */
const NOBODY = '(nobody)'
const visit = (url: string) => window.open(url, '_blank', 'noopener')
const choices = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }))
const when = (at: string) => <span className="muted">{ago(at)}</span>
const day = (at: string) => (at ? new Date(at) : null)
const none = <span className="faint">—</span>

export function Pulls({ items: have, project, tasks, snap, branch }: { items: Pull[]; project: Project; tasks: Task[]; snap: RepoSnapshot; branch?: string }) {
  const { items, more } = useMorePages(readKey(snap.repo, 'pulls', snap.at), have, p => String(p.number), 1, have.length >= 40, page => pullsPage(snap.repo, page))
  const columns = useMemo<TableColumn<Pull>[]>(() => [
    { id: 'title', header: 'Pull request', hideable: false, card: 'title', sortValue: p => p.title, searchValue: p => [p.title, p.head, ...(p.labels ?? []).map(l => l.name), ...linkedTasks(tasks, project, 'pr', p.number).map(t => t.title)].join(' '),
      cell: p => <button type="button" className="cell-open" onClick={() => setParam('pr', String(p.number))}><PullIcon pull={p} size={15} />{p.title}</button> },
    { id: 'number', header: 'Number', width: '6rem', card: 'subtitle', sortValue: p => p.number, searchValue: p => `#${p.number}`, cell: p => <span className="key">#{p.number}</span> },
    { id: 'author', header: 'Author', width: '8rem', card: 'meta', sortValue: p => p.author, cell: p => p.author ?? none, cardCell: p => p.author },
    { id: 'review', header: 'Review', width: '8rem', card: 'plain', cardCell: p => p.review && <Pill tone={REVIEW[p.review].tone}>{REVIEW[p.review].text}</Pill>, sortValue: p => (p.review ? REVIEW[p.review].text : null), searchValue: () => '', cell: p => (p.review ? <Pill tone={REVIEW[p.review].tone}>{REVIEW[p.review].text}</Pill> : none) },
    { id: 'checks', header: 'Checks', width: '8rem', card: 'plain', cardCell: p => p.checks && <ChecksMark checks={p.checks} />, sortValue: p => p.checks, searchValue: () => '', cell: p => (p.checks ? <ChecksMark checks={p.checks} /> : none) },
    { id: 'updated', header: 'Updated', width: '8rem', align: 'end', card: 'meta', sortValue: p => day(p.updatedAt), cell: p => when(p.updatedAt) },
  ], [project, tasks])
  const filters = useMemo<TableFilter<Pull>[]>(() => [
    { id: 'author', label: 'Author', options: choices(items.map(p => p.author)), value: p => p.author },
    { id: 'label', label: 'Label', options: choices(items.flatMap(p => (p.labels ?? []).map(l => l.name))), value: p => (p.labels ?? []).map(l => l.name) },
  ], [items])
  const [shown, control] = useShown()
  // On another branch than the default, only the pull requests from it or into it.
  const onBranch = branch && branch !== snap.defaultBranch ? items.filter(p => p.head === branch || p.base === branch) : items
  const open = onBranch.filter(p => p.state === 'open')
  const list = shown === 'all' ? onBranch : shown === 'open' ? open : onBranch.filter(p => p.state !== 'open')
  return <GhList id="pulls" projectId={project.id} noun={['pull request', 'pull requests']} items={list} columns={columns} filters={filters} pageKey={`${shown}:${branch}`}
    lead={control({ open: open.length, closed: onBranch.length - open.length, all: onBranch.length })} rowId={p => String(p.number)} open={p => setParam('pr', String(p.number))} more={more}
    actions={snap.canPush && <Button small icon={<Plus size={14} />} onClick={() => newPull(project, snap, { head: branch ?? undefined })}>New pull request</Button>}
    icon={p => ({ icon: <PullIcon pull={p} size={18} /> })} row={p => <PullRow key={p.number} pull={p} project={project} tasks={tasks} />} />
}

export function Issues({ items: have, project, tasks, actions, snap }: { items: Issue[]; project: Project; tasks: Task[]; actions: React.ReactNode; snap: RepoSnapshot }) {
  const { items, more } = useMorePages(readKey(snap.repo, 'issues', snap.at), have, i => String(i.number), 1, have.length >= 60, page => issuesPage(snap.repo, page))
  const columns = useMemo<TableColumn<Issue>[]>(() => [
    { id: 'title', header: 'Issue', hideable: false, card: 'title', sortValue: i => i.title, searchValue: i => [i.title, ...i.labels.map(l => l.name)].join(' '),
      cell: i => <button type="button" className="cell-open" onClick={() => setParam('issue', String(i.number))}><IssueIcon issue={i} size={15} />{i.title}</button> },
    { id: 'number', header: 'Number', width: '6rem', card: 'subtitle', sortValue: i => i.number, searchValue: i => `#${i.number}`, cell: i => <span className="key">#{i.number}</span> },
    { id: 'author', header: 'Author', width: '8rem', card: 'meta', sortValue: i => i.author, cell: i => i.author ?? none, cardCell: i => i.author },
    { id: 'assignees', header: 'Assigned to', width: '9rem', card: 'meta', cardCell: i => i.assignees.length > 0 && `for ${i.assignees.join(', ')}`, sortValue: i => i.assignees.join(', '), cell: i => i.assignees.join(', ') || none },
    { id: 'comments', header: 'Comments', width: '7rem', card: 'meta', cardCell: i => i.comments > 0 && plural(i.comments, 'comment'), align: 'end', sortValue: i => i.comments, cell: i => i.comments || none },
    { id: 'updated', header: 'Updated', width: '8rem', align: 'end', card: 'meta', sortValue: i => day(i.updatedAt), cell: i => when(i.updatedAt) },
  ], [])
  const filters = useMemo<TableFilter<Issue>[]>(() => [
    { id: 'author', label: 'Author', options: choices(items.map(i => i.author)), value: i => i.author },
    { id: 'assignee', label: 'Assigned to', options: [...choices(items.flatMap(i => i.assignees)), { value: NOBODY, label: 'Nobody' }], value: i => (i.assignees.length ? i.assignees : [NOBODY]) },
    { id: 'label', label: 'Label', options: choices(items.flatMap(i => i.labels.map(l => l.name))), value: i => i.labels.map(l => l.name) },
  ], [items])
  const [shown, control] = useShown()
  const open = items.filter(i => i.state === 'open')
  const list = shown === 'all' ? items : shown === 'open' ? open : items.filter(i => i.state !== 'open')
  return <GhList id="issues" projectId={project.id} noun={['issue', 'issues']} items={list} columns={columns} filters={filters} actions={actions} more={more} pageKey={shown}
    lead={control({ open: open.length, closed: items.length - open.length, all: items.length })} rowId={i => String(i.number)} open={i => setParam('issue', String(i.number))}
    icon={i => ({ icon: <IssueIcon issue={i} size={18} /> })} row={i => <IssueRow key={i.number} issue={i} project={project} tasks={tasks} />} />
}

/** Copy something to the clipboard, and say so. */
export const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: `Copied ${what}` }))

/** What can be done with a branch, from its row. */
function BranchMenu({ branch: b, snap, project }: { branch: Branch; snap: RepoSnapshot; project: Project }) {
  const isDefault = b.name === snap.defaultBranch
  const pull = snap.pulls.find(p => p.state === 'open' && p.head === b.name)
  type Pick = 'code' | 'commits' | 'compare' | 'pull' | 'branch' | 'tag' | 'rename' | 'copy' | 'github' | 'delete'
  const pick = (v: Pick) => {
    if (v === 'code') setParams({ show: 'code', ref: b.name, path: null })
    else if (v === 'commits') setParams({ show: 'commits', ref: isDefault ? null : b.name })
    else if (v === 'compare') setParam('compare', `${snap.defaultBranch}...${b.name}`)
    else if (v === 'pull') { if (pull) setParam('pr', String(pull.number)); else void newPull(project, snap, { head: b.name }) }
    else if (v === 'branch') newBranch(project, snap, { from: b.name })
    else if (v === 'tag') newTag(project, { from: b.name })
    else if (v === 'copy') void copy(b.name, 'the branch name')
    else if (v === 'github') visit(`${snap.url}/tree/${b.name.split('/').map(encodeURIComponent).join('/')}`)
    else if (v === 'rename') openForm({
      title: `Rename ${b.name}`, submitLabel: 'Rename', description: isDefault ? 'This is the default branch: other clones will need to rename theirs too.' : 'Its open pull requests move with it.',
      fields: [{ key: 'to', label: 'New name', required: true, initial: b.name }],
      onSubmit: async v => { if (v.to !== b.name && !(await repoAct('branch.rename', { projectId: project.id, name: b.name, to: v.to }))) return 'GitHub didn’t accept it.' },
    })
    else if (v === 'delete') confirmAction(`Delete branch ${b.name}?`, `Its last commit is ${b.sha.slice(0, 7)}: right after, DevFlow offers to restore it.`, 'Delete branch', async () => {
      if (!(await repoAct('branch.delete', { projectId: project.id, name: b.name }))) return
      useUi.getState().toast({ text: `Deleted ${b.name}`, action: { label: 'Restore', run: () => void repoAct('branch.create', { projectId: project.id, name: b.name, sha: b.sha }) } })
    })
  }
  return <Menu<Pick> label={`Actions for ${b.name}`} placement="bottom-end" onPick={pick} items={[
    { value: 'code', label: 'Browse code', icon: <FolderTree size={14} /> },
    { value: 'commits', label: 'Commits', icon: <GitCommitHorizontal size={14} /> },
    ...(!isDefault ? [{ value: 'compare' as const, label: `Compare with ${snap.defaultBranch}`, icon: <ArrowLeftRight size={14} /> }] : []),
    ...(!isDefault && snap.canPush ? [{ value: 'pull' as const, label: pull ? `Pull request #${pull.number}` : 'Open a pull request', icon: <GitPullRequest size={14} /> }] : []),
    'divider',
    ...(snap.canPush ? [{ value: 'branch' as const, label: 'New branch from here', icon: <GitBranch size={14} /> }, { value: 'tag' as const, label: 'Tag the latest commit', icon: <Tag size={14} /> }, { value: 'rename' as const, label: 'Rename…', icon: <Pencil size={14} /> }] : []),
    { value: 'copy', label: 'Copy name', icon: <Copy size={14} /> },
    { value: 'github', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
    ...(!isDefault && snap.canPush ? ['divider' as const, { value: 'delete' as const, label: 'Delete…', icon: <Trash2 size={14} />, danger: true }] : []),
  ]} trigger={p => <IconButton small label={`More for ${b.name}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
}

export function Branches({ snap, project }: { project: Project; snap: RepoSnapshot }) {
  // The default branch first, then the ones worked on last.
  const sorted = useMemo(() => [...snap.branches].sort((a, b) => Number(b.name === snap.defaultBranch) - Number(a.name === snap.defaultBranch) || b.date.localeCompare(a.date)), [snap])
  const { items, more } = useMorePages(readKey(snap.repo, 'branches', snap.at), sorted, b => b.name, 1, snap.branches.length >= 60, page => branchesPage(snap.repo, page))
  const pullOf = (b: Branch) => (b.name === snap.defaultBranch ? undefined : snap.pulls.find(p => p.state === 'open' && p.head === b.name))
  const open = (b: Branch) => (b.name === snap.defaultBranch ? setParams({ show: 'code', ref: b.name, path: null }) : setParam('compare', `${snap.defaultBranch}...${b.name}`))
  const columns = useMemo<TableColumn<Branch>[]>(() => [
    { id: 'name', header: 'Branch', hideable: false, card: 'title', sortValue: b => b.name, cell: b => <button type="button" className="cell-open mono" onClick={() => open(b)}>{b.name}</button> },
    { id: 'message', header: 'Latest commit', card: 'plain', sortValue: b => b.message, cell: b => b.message },
    { id: 'pull', header: 'Pull request', width: '8rem', card: 'meta', cardCell: b => { const p = pullOf(b); return p && <span className="link-mark"><PullIcon pull={p} size={13} />#{p.number}</span> }, sortValue: b => pullOf(b)?.number, cell: b => { const p = pullOf(b); return p ? <span className="link-mark"><PullIcon pull={p} size={13} />#{p.number}</span> : none } },
    { id: 'date', header: 'When', width: '8rem', align: 'end', card: 'meta', sortValue: b => day(b.date), cell: b => (b.date ? when(b.date) : none), cardCell: b => b.date && when(b.date) },
  ], [snap])
  const filters = useMemo<TableFilter<Branch>[]>(() => [
    { id: 'pull', label: 'Pull request', options: [{ value: 'yes', label: 'With one open' }, { value: 'no', label: 'Without' }], value: b => (pullOf(b) ? 'yes' : 'no') },
    { kind: 'date-range', id: 'date', label: 'When', value: b => day(b.date) },
  ], [snap])
  return <GhList id="branches" projectId={project.id} noun={['branch', 'branches']} items={items} columns={columns} filters={filters} rowId={b => b.name} open={open} more={more}
    actions={snap.canPush && <Button small icon={<Plus size={14} />} onClick={() => newBranch(project, snap)}>New branch</Button>}
    rowActions={b => <BranchMenu branch={b} snap={snap} project={project} />}
    icon={b => ({ icon: <GitBranch size={18} />, tone: b.name === snap.defaultBranch ? 'accent' : undefined })} row={b => <BranchRow key={b.name} branch={b} snap={snap} actions={<BranchMenu branch={b} snap={snap} project={project} />} />} />
}

const RELEASE_COLUMNS: TableColumn<Release>[] = [
  { id: 'name', header: 'Release', hideable: false, card: 'title', sortValue: r => r.name, cell: r => <button type="button" className="cell-open" onClick={() => setParam('release', r.tag)}>{r.name}</button> },
  { id: 'tag', header: 'Tag', width: '8rem', card: 'subtitle', sortValue: r => r.tag, cell: r => <span className="key">{r.tag}</span> },
  { id: 'kind', header: 'Kind', width: '8rem', card: 'badge', cell: r => <ReleasePill release={r} /> },
  { id: 'author', header: 'Author', width: '9rem', card: 'meta', sortValue: r => r.author, cell: r => r.author ?? none, cardCell: r => r.author },
  { id: 'at', header: 'When', width: '8rem', align: 'end', card: 'meta', sortValue: r => day(r.at), cell: r => when(r.at) },
]
const RELEASE_FILTERS: TableFilter<Release>[] = [
  { id: 'kind', label: 'Kind', options: [{ value: 'release', label: 'Release' }, { value: 'pre', label: 'Pre-release' }, { value: 'draft', label: 'Draft' }], value: r => (r.draft ? 'draft' : r.prerelease ? 'pre' : 'release') },
  { kind: 'date-range', id: 'at', label: 'When', value: r => day(r.at) },
]
export function Releases({ items: have, project, snap, total, lead }: { project: Project; snap: RepoSnapshot; items: Release[]; total: number; lead?: React.ReactNode }) {
  const { items, more } = useMorePages(readKey(snap.repo, 'releases', snap.at), have, r => r.tag, 1, total > have.length, page => releasesPage(snap.repo, page))
  return <GhList lead={lead} id="releases" projectId={project.id} noun={['release', 'releases']} items={items} columns={RELEASE_COLUMNS} filters={RELEASE_FILTERS} rowId={r => r.tag} open={r => setParam('release', r.tag)} more={more}
    actions={snap.canPush && <Button small icon={<Rocket size={14} />} onClick={() => newRelease(project, snap)}>New release</Button>}
    icon={() => ({ icon: <Tag size={18} /> })} row={r => <ReleaseRow key={r.tag} release={r} />} />
}

/** Every tag, with what can be done with it. */
export function Tags({ project, snap, releases, lead }: { project: Project; snap: RepoSnapshot; releases: Release[]; lead?: React.ReactNode }) {
  const pages = usePages(readKey(snap.repo, 'tags-all', snap.at), page => readTags(snap.repo, page), TAGS)
  const released = new Set(releases.map(r => r.tag))
  type Pick = 'release' | 'code' | 'commits' | 'copy' | 'delete'
  const menu = (t: TagItem) => <Menu<Pick> label={`Actions for ${t.name}`} placement="bottom-end" onPick={v => {
    if (v === 'release') { if (released.has(t.name)) setParam('release', t.name); else newRelease(project, snap, { tag: t.name }) }
    else if (v === 'code') setParams({ show: 'code', ref: t.name, path: null })
    else if (v === 'commits') setParams({ show: 'commits', ref: t.name })
    else if (v === 'copy') void copy(t.name, 'the tag')
    else confirmAction(`Delete tag ${t.name}?`, released.has(t.name) ? 'Its release stays, as a draft without a tag.' : 'The commit it points at stays.', 'Delete tag', () => repoAct('tag.delete', { projectId: project.id, name: t.name }))
  }} items={[
    { value: 'release', label: released.has(t.name) ? 'Release' : 'Publish a release…', icon: <Rocket size={14} /> },
    { value: 'code', label: 'Browse code', icon: <FolderTree size={14} /> },
    { value: 'commits', label: 'Commits', icon: <GitCommitHorizontal size={14} /> },
    { value: 'copy', label: 'Copy name', icon: <Copy size={14} /> },
    ...(snap.canPush ? ['divider' as const, { value: 'delete' as const, label: 'Delete…', icon: <Trash2 size={14} />, danger: true }] : []),
  ]} trigger={p => <IconButton small label={`More for ${t.name}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
  const columns: TableColumn<TagItem>[] = [
    { id: 'name', header: 'Tag', hideable: false, card: 'title', sortValue: t => t.name, cell: t => <button type="button" className="cell-open mono" onClick={() => setParam('commit', t.sha)}>{t.name}</button> },
    { id: 'sha', header: 'Commit', width: '7rem', card: 'subtitle', cell: t => <span className="key">{t.sha.slice(0, 7)}</span> },
    { id: 'release', header: 'Release', width: '8rem', card: 'badge', cell: t => (released.has(t.name) ? <Pill tone="green">Released</Pill> : none), cardCell: t => released.has(t.name) && <Pill tone="green">Released</Pill> },
  ]
  if (!pages.loaded && pages.busy) return <Ghost><Tags project={project} snap={snap} releases={releases} lead={lead} /></Ghost>
  if (pages.error && !pages.items.length) return <p className="notice amber">{pages.error} <button type="button" className="link-btn" onClick={pages.retry}>Try again</button></p>
  return <Ghost on={false}><GhList lead={lead} id="tags" projectId={project.id} noun={['tag', 'tags']} empty={{ art: 'tasks', title: 'No tags yet', body: 'A tag names one commit, such as the one a version was built from.', action: snap.canPush && <Button variant="primary" icon={<Plus size={14} />} onClick={() => newTag(project, { from: snap.defaultBranch ?? undefined })}>New tag</Button> }} items={pages.items} columns={columns} filters={[]} rowId={t => t.name} open={t => setParam('commit', t.sha)}
    more={pages.more ? { load: pages.loadMore, loading: pages.busy, failed: !!pages.error } : null} rowActions={menu}
    actions={snap.canPush && <Button small icon={<Plus size={14} />} onClick={() => newTag(project, { from: snap.defaultBranch ?? undefined })}>New tag</Button>}
    icon={() => ({ icon: <Tag size={18} /> })} row={t => (
      <div key={t.name} className="row gh-row">
        <button type="button" className="row-open" aria-label={`Open the commit of ${t.name}`} onClick={() => setParam('commit', t.sha)} />
        <Tag size={15} className="gh" aria-hidden="true" />
        <div className="gh-main"><span className="row-title mono">{t.name}</span><span className="faint">commit {t.sha.slice(0, 7)}</span></div>
        <div className="row-meta">{released.has(t.name) && <Pill tone="green">Released</Pill>}{menu(t)}</div>
      </div>)} /></Ghost>
}
