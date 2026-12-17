import React, { useMemo } from 'react'
import { GitBranch, GitCommitHorizontal, List, Tag } from 'lucide-react'
import type { Release, RepoDetails } from '../../core/github/details'
import type { Branch, Commit, Issue, Pull, RepoSnapshot } from '../../core/github/repo'
import type { Project, Task } from '../../core/model/schemas'
import { ago, plural } from '../../app/format'
import { setParam } from '../../app/router'
import { DataTable, Pill, pageViewKey, type CardTone, type TableColumn, type TableFilter } from '../../ui'
import { BranchRow, ChecksMark, CommitRow, IssueIcon, IssueRow, linkedTasks, PullIcon, PullRow, ReleasePill, ReleaseRow, REVIEW } from './rows'

/* The full lists of the GitHub tab: each as rows, a table or cards, with its own filters. */

interface ListProps<T> { id: string; projectId: string; noun: readonly [string, string]; items: T[]; columns: TableColumn<T>[]; filters: TableFilter<T>[]; rowId: (item: T) => string; row: (item: T) => React.ReactNode; open: (item: T) => void; actions?: React.ReactNode; openFirst?: boolean; icon: (item: T) => { icon: React.ReactNode; tone?: CardTone } }
function GhList<T>({ id, projectId, noun, items, columns, filters, rowId, row, open, actions, openFirst, icon }: ListProps<T>) {
  return <DataTable label={noun[1]} noun={noun} data={items} columns={columns} filters={filters} getRowId={rowId} searchPlaceholder="Find…" persistKey={pageViewKey(`github-${id}`, projectId)} actions={actions}
    selectable={false} cardIcon={icon} defaultView="list" defaultState={{ pageSize: 25, ...(openFirst ? { filters: { state: ['open'] } } : {}) }} onRowOpen={open}
    views={[{ id: 'list', label: 'List', icon: <List size={14} />, paged: true, render: shown => <div className="rows">{shown.map(row)}</div> }]} />
}

/** Not a login GitHub allows, so nobody has it. */
const NOBODY = '(nobody)'
const visit = (url: string) => window.open(url, '_blank', 'noopener')
const choices = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }))
const when = (at: string) => <span className="muted">{ago(at)}</span>
const day = (at: string) => (at ? new Date(at) : null)
const none = <span className="faint">—</span>
const outside = (href: string, text: string, mono?: boolean) => <a className={mono ? 'cell-open mono' : 'cell-open'} href={href} target="_blank" rel="noreferrer">{text}</a>

export function Pulls({ items, project, tasks }: { items: Pull[]; project: Project; tasks: Task[] }) {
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
    { id: 'state', label: 'State', options: [{ value: 'open', label: 'Open' }, { value: 'merged', label: 'Merged' }, { value: 'closed', label: 'Closed' }], value: p => p.state },
    { id: 'author', label: 'Author', options: choices(items.map(p => p.author)), value: p => p.author },
    { id: 'label', label: 'Label', options: choices(items.flatMap(p => (p.labels ?? []).map(l => l.name))), value: p => (p.labels ?? []).map(l => l.name) },
    { id: 'checks', label: 'Checks', options: [{ value: 'passing', label: 'Passing' }, { value: 'failing', label: 'Failing' }, { value: 'running', label: 'Running' }], value: p => p.checks },
  ], [items])
  return <GhList id="pulls" projectId={project.id} noun={['pull request', 'pull requests']} items={items} columns={columns} filters={filters} openFirst rowId={p => String(p.number)} open={p => setParam('pr', String(p.number))}
    icon={p => ({ icon: <PullIcon pull={p} size={18} /> })} row={p => <PullRow key={p.number} pull={p} project={project} tasks={tasks} />} />
}

export function Issues({ items, project, tasks, actions }: { items: Issue[]; project: Project; tasks: Task[]; actions: React.ReactNode }) {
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
    { id: 'state', label: 'State', options: [{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }], value: i => i.state },
    { id: 'author', label: 'Author', options: choices(items.map(i => i.author)), value: i => i.author },
    { id: 'assignee', label: 'Assigned to', options: [...choices(items.flatMap(i => i.assignees)), { value: NOBODY, label: 'Nobody' }], value: i => (i.assignees.length ? i.assignees : [NOBODY]) },
    { id: 'label', label: 'Label', options: choices(items.flatMap(i => i.labels.map(l => l.name))), value: i => i.labels.map(l => l.name) },
  ], [items])
  return <GhList id="issues" projectId={project.id} noun={['issue', 'issues']} items={items} columns={columns} filters={filters} actions={actions} openFirst rowId={i => String(i.number)} open={i => setParam('issue', String(i.number))}
    icon={i => ({ icon: <IssueIcon issue={i} size={18} /> })} row={i => <IssueRow key={i.number} issue={i} project={project} tasks={tasks} />} />
}

export function Commits({ items, details, projectId }: { projectId: string; items: Commit[]; details?: RepoDetails | null }) {
  const columns = useMemo<TableColumn<Commit>[]>(() => [
    { id: 'message', header: 'Commit', hideable: false, card: 'title', sortValue: c => c.message, cell: c => outside(c.url, c.message.split('\n')[0]) },
    { id: 'sha', header: 'Id', width: '6rem', card: 'subtitle', searchValue: c => c.sha, cell: c => <span className="key">{c.sha.slice(0, 7)}</span> },
    { id: 'author', header: 'Author', width: '10rem', card: 'meta', sortValue: c => c.author, cell: c => c.author ?? none, cardCell: c => c.author },
    { id: 'files', header: 'Files', width: '6rem', card: 'meta', cardCell: c => { const n = details?.commits[c.sha]?.files; return n ? plural(n, 'file') : null }, align: 'end', sortValue: c => details?.commits[c.sha]?.files, cell: c => details?.commits[c.sha]?.files ?? none },
    { id: 'date', header: 'When', width: '8rem', align: 'end', card: 'meta', sortValue: c => day(c.date), cell: c => when(c.date) },
  ], [details])
  const filters = useMemo<TableFilter<Commit>[]>(() => [
    { id: 'author', label: 'Author', options: choices(items.map(c => c.author)), value: c => c.author },
    { kind: 'date-range', id: 'date', label: 'When', value: c => day(c.date) },
  ], [items])
  return <GhList id="commits" projectId={projectId} noun={['commit', 'commits']} items={items} columns={columns} filters={filters} rowId={c => c.sha} open={c => visit(c.url)} icon={() => ({ icon: <GitCommitHorizontal size={18} /> })} row={c => <CommitRow key={c.sha} commit={c} details={details} />} />
}

export function Branches({ snap, projectId }: { projectId: string; snap: RepoSnapshot }) {
  const url = (b: Branch) => `${snap.url}/tree/${b.name.split('/').map(encodeURIComponent).join('/')}`
  // The default branch first, then the ones worked on last.
  const items = useMemo(() => [...snap.branches].sort((a, b) => Number(b.name === snap.defaultBranch) - Number(a.name === snap.defaultBranch) || b.date.localeCompare(a.date)), [snap])
  const pullOf = (b: Branch) => (b.name === snap.defaultBranch ? undefined : snap.pulls.find(p => p.state === 'open' && p.head === b.name))
  const columns = useMemo<TableColumn<Branch>[]>(() => [
    { id: 'name', header: 'Branch', hideable: false, card: 'title', sortValue: b => b.name, cell: b => outside(url(b), b.name, true) },
    { id: 'message', header: 'Latest commit', card: 'plain', sortValue: b => b.message, cell: b => b.message },
    { id: 'pull', header: 'Pull request', width: '8rem', card: 'meta', cardCell: b => { const p = pullOf(b); return p && <span className="link-mark"><PullIcon pull={p} size={13} />#{p.number}</span> }, sortValue: b => pullOf(b)?.number, cell: b => { const p = pullOf(b); return p ? <span className="link-mark"><PullIcon pull={p} size={13} />#{p.number}</span> : none } },
    { id: 'date', header: 'When', width: '8rem', align: 'end', card: 'meta', sortValue: b => day(b.date), cell: b => (b.date ? when(b.date) : none), cardCell: b => b.date && when(b.date) },
  ], [snap])
  const filters = useMemo<TableFilter<Branch>[]>(() => [
    { id: 'pull', label: 'Pull request', options: [{ value: 'yes', label: 'With one open' }, { value: 'no', label: 'Without' }], value: b => (pullOf(b) ? 'yes' : 'no') },
    { kind: 'date-range', id: 'date', label: 'When', value: b => day(b.date) },
  ], [snap])
  return <GhList id="branches" projectId={projectId} noun={['branch', 'branches']} items={items} columns={columns} filters={filters} rowId={b => b.name} open={b => visit(url(b))} icon={b => ({ icon: <GitBranch size={18} />, tone: b.name === snap.defaultBranch ? 'accent' : undefined })} row={b => <BranchRow key={b.name} branch={b} snap={snap} />} />
}

const RELEASE_COLUMNS: TableColumn<Release>[] = [
  { id: 'name', header: 'Release', hideable: false, card: 'title', sortValue: r => r.name, cell: r => outside(r.url, r.name) },
  { id: 'tag', header: 'Tag', width: '8rem', card: 'subtitle', sortValue: r => r.tag, cell: r => <span className="key">{r.tag}</span> },
  { id: 'kind', header: 'Kind', width: '8rem', card: 'badge', cell: r => <ReleasePill release={r} /> },
  { id: 'author', header: 'Author', width: '9rem', card: 'meta', sortValue: r => r.author, cell: r => r.author ?? none, cardCell: r => r.author },
  { id: 'at', header: 'When', width: '8rem', align: 'end', card: 'meta', sortValue: r => day(r.at), cell: r => when(r.at) },
]
const RELEASE_FILTERS: TableFilter<Release>[] = [
  { id: 'kind', label: 'Kind', options: [{ value: 'release', label: 'Release' }, { value: 'pre', label: 'Pre-release' }, { value: 'draft', label: 'Draft' }], value: r => (r.draft ? 'draft' : r.prerelease ? 'pre' : 'release') },
  { kind: 'date-range', id: 'at', label: 'When', value: r => day(r.at) },
]
export const Releases = ({ items, projectId }: { projectId: string; items: Release[] }) =>
  <GhList id="releases" projectId={projectId} noun={['release', 'releases']} items={items} columns={RELEASE_COLUMNS} filters={RELEASE_FILTERS} rowId={r => r.url} open={r => visit(r.url)} icon={() => ({ icon: <Tag size={18} /> })} row={r => <ReleaseRow key={r.url} release={r} />} />
