import { useMemo, useState } from 'react'
import { Archive, CheckCircle2, Copy, ExternalLink, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
import { useUi } from '@devflow/kit/data/state'
import { Avatar, Button, DataTable, IconButton, Menu, Pill, Switch, type BulkAction, type TableColumn, type TableFilter, type Tone } from '@devflow/ui'

/** The Sandbox's DataTable: 64 made-up issues, every feature on, and switches for the states a real screen hits. */

type Status = 'Backlog' | 'Todo' | 'In Progress' | 'In Review' | 'Done'
type Priority = 'Urgent' | 'High' | 'Medium' | 'Low'
interface Issue {
  id: string; key: string; title: string; status: Status; priority: Priority; assignee: string | null
  labels: string[]; points: number | null; project: string; updated: Date; description: string
}

const STATUS_TONE: Record<Status, Tone> = { Backlog: undefined, Todo: 'blue', 'In Progress': 'amber', 'In Review': 'violet', Done: 'green' }
const PRIORITY_TONE: Record<Priority, Tone> = { Urgent: 'red', High: 'amber', Medium: 'blue', Low: undefined }
const PRIORITY_RANK: Record<Priority, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 }
const STATUSES: Status[] = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done']
const PRIORITIES: Priority[] = ['Urgent', 'High', 'Medium', 'Low']
const PEOPLE = ['ann', 'bob', 'cy', 'dana', null] as const
const LABELS = ['bug', 'sync', 'ui', 'docs', 'perf', 'api']
const PROJECTS = ['DevFlow v2', 'Billing service', 'Personal site']
const TITLES = [
  'Field-level merge for sync conflicts', 'Retry with backoff on 422 from GitHub', 'Popup flashes white in dark mode', 'Write AGENTS.md generator',
  'Benchmark Dexie liveQuery with 10k tasks', 'Design the invoice PDF layout', 'Rotate the Stripe test keys', 'Keyboard shortcuts cheat sheet',
  'Command palette fuzzy ranking', 'Empty states for every list', 'Export time entries as CSV', 'Webhook signature verification',
  'Sidebar remembers folded groups', 'Agent run approval flow', 'Markdown tables in notes', 'Offline queue for writes',
]

/** Deterministic "random", so the demo looks the same on every load (and in screenshots). */
const pick = <T,>(list: readonly T[], n: number) => list[n % list.length]
function makeIssues(): Issue[] {
  const now = new Date(2026, 11, 14, 12).getTime()
  return Array.from({ length: 64 }, (_, i) => {
    const n = (i * 7919 + 13) % 997
    return {
      id: `i${i}`, key: `DF-${120 + i}`, title: `${pick(TITLES, i)}${i >= TITLES.length ? ` (${Math.floor(i / TITLES.length) + 1})` : ''}`,
      status: pick(STATUSES, n), priority: pick(PRIORITIES, n >> 2), assignee: pick(PEOPLE, n >> 1),
      labels: LABELS.filter((_, j) => (n >> j) % 3 === 0).slice(0, 3), points: n % 6 === 0 ? null : pick([1, 2, 3, 5, 8], n >> 3),
      project: pick(PROJECTS, n >> 4), updated: new Date(now - ((n * 37) % 40) * 864e5 - (n % 24) * 36e5),
      description: `Repro steps, acceptance criteria and links live here. Opened from the popup; ${n % 2 ? 'blocked on the API change' : 'ready to pick up'}.`,
    }
  })
}

const ago = (d: Date) => {
  const days = Math.round((new Date(2026, 11, 14, 12).getTime() - d.getTime()) / 864e5)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days} days ago` : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const columns: TableColumn<Issue>[] = [
  { id: 'key', header: 'ID', width: '5.5rem', cell: r => <span className="key">{r.key}</span>, sortValue: r => r.key, searchValue: r => r.key, card: 'subtitle' },
  { id: 'title', header: 'Title', cell: r => <span className="dt-strong">{r.title}</span>, sortValue: r => r.title, hideable: false, card: 'title' },
  { id: 'status', header: 'Status', width: '8.5rem', cell: r => <Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill>, sortValue: r => STATUSES.indexOf(r.status), exportValue: r => r.status, searchValue: r => r.status, card: 'badge' },
  { id: 'priority', header: 'Priority', width: '7rem', card: 'plain', cell: r => <Pill tone={PRIORITY_TONE[r.priority]} outline={r.priority === 'Low'}>{r.priority}</Pill>, sortValue: r => PRIORITY_RANK[r.priority], exportValue: r => r.priority, searchValue: r => r.priority },
  { id: 'assignee', header: 'Assignee', width: '9rem', card: 'meta', cardCell: r => (r.assignee ? `@${r.assignee}` : 'Unassigned'), cell: r => r.assignee ? <span className="dt-person"><Avatar login={r.assignee} url="" />@{r.assignee}</span> : <span className="muted">Unassigned</span>, sortValue: r => r.assignee, searchValue: r => r.assignee ?? '' },
  { id: 'labels', header: 'Labels', card: 'plain', cardCell: r => r.labels.length > 0 && <span className="dt-tags">{r.labels.map(l => <span key={l} className="key">{l}</span>)}</span>, cell: r => r.labels.length ? <span className="dt-tags">{r.labels.map(l => <span key={l} className="key">{l}</span>)}</span> : <span className="muted">—</span>, searchValue: r => r.labels.join(' '), exportValue: r => r.labels.join(', '), hiddenByDefault: false },
  { id: 'project', header: 'Project', cell: r => r.project, sortValue: r => r.project, hiddenByDefault: true },
  { id: 'points', header: 'Points', width: '5rem', align: 'end', card: 'meta', cardCell: r => r.points && `${r.points} ${r.points === 1 ? 'point' : 'points'}`, cell: r => r.points ?? <span className="muted">—</span>, sortValue: r => r.points },
  { id: 'updated', header: 'Updated', width: '8rem', align: 'end', card: 'meta', cell: r => <span className="muted">{ago(r.updated)}</span>, sortValue: r => r.updated, exportValue: r => r.updated },
]

const filters: TableFilter<Issue>[] = [
  { id: 'status', label: 'Status', options: STATUSES.map(s => ({ value: s, label: s })), value: r => r.status },
  { id: 'priority', label: 'Priority', options: PRIORITIES.map(p => ({ value: p, label: p })), value: r => r.priority },
  { id: 'assignee', label: 'Assignee', options: [...PEOPLE.filter(Boolean).map(p => ({ value: p!, label: `@${p}` })), { value: 'none', label: 'Unassigned' }], value: r => r.assignee ?? 'none' },
  { id: 'labels', label: 'Labels', options: LABELS.map(l => ({ value: l, label: l })), value: r => r.labels },
  { kind: 'date-range', id: 'updated', label: 'Updated', value: r => r.updated },
]

export function TableDemo() {
  const [issues, setIssues] = useState(makeIssues)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [emptyData, setEmptyData] = useState(false)
  const [grouped, setGrouped] = useState(false)
  const [reloading, setReloading] = useState(false)
  const toast = useUi(s => s.toast)

  const reload = () => { setReloading(true); setTimeout(() => setReloading(false), 900) }
  const bulk = (rows: Issue[]): BulkAction<Issue>[] => [
    { id: 'done', label: 'Mark done', icon: <CheckCircle2 size={15} />, run: (sel, clear) => {
      const ids = new Set(sel.map(r => r.id))
      setIssues(all => all.map(r => (ids.has(r.id) ? { ...r, status: 'Done' } : r)))
      toast({ text: `Marked ${sel.length} done` }); clear()
    } },
    { id: 'archive', label: 'Archive', icon: <Archive size={15} />, run: (sel, clear) => { toast({ text: `Archived ${sel.length}` }); clear() } },
    { id: 'delete', label: 'Delete', icon: <Trash2 size={15} />, danger: true, run: (sel, clear) => {
      const ids = new Set(sel.map(r => r.id))
      setIssues(all => all.filter(r => !ids.has(r.id)))
      toast({ text: `Deleted ${sel.length}` }); clear()
    } },
  ]
  const data = useMemo(() => (emptyData ? [] : issues), [emptyData, issues])

  return (
    <div className="ds-table-demo">
      <div className="ds-row ds-table-switches">
        <Switch checked={loading} onChange={setLoading} label="Loading">Loading</Switch>
        <Switch checked={error} onChange={setError} label="Error">Error</Switch>
        <Switch checked={emptyData} onChange={setEmptyData} label="No rows">No rows</Switch>
        <Switch checked={grouped} onChange={setGrouped} label="Group by status">Group by status</Switch>
      </div>
      <DataTable
        label="Issues" noun={['issue', 'issues']} data={data} columns={columns} getRowId={r => r.id}
        filters={filters} searchPlaceholder="Search issues…" exportName="issues" persistKey="sandbox-issues"
        loading={loading} error={error ? 'The GitHub API answered 502 Bad Gateway. Your data is safe on this device.' : null}
        onReload={reload} reloading={reloading}
        groupBy={grouped ? r => r.status : undefined}
        defaultState={{ sort: { id: 'updated', direction: 'desc' } }}
        onRowOpen={r => toast({ text: `Open ${r.key}: ${r.title}` })}
        renderDetail={r => (
          <div className="ds-issue-detail">
            <div className="ds-issue-main">
              <h4>Description</h4>
              <p>{r.description}</p>
              <div className="ds-issue-actions">
                <Button size="s" icon={<ExternalLink size={14} />} onClick={() => toast({ text: `Open ${r.key}` })}>Open issue</Button>
                <Button size="s" variant="ghost" icon={<Copy size={14} />} onClick={() => toast({ text: `Copied ${r.key}` })}>Copy link</Button>
              </div>
            </div>
            <dl className="ds-issue-props">
              <div><dt>Project</dt><dd>{r.project}</dd></div>
              <div><dt>Assignee</dt><dd>{r.assignee ? `@${r.assignee}` : 'Unassigned'}</dd></div>
              <div><dt>Points</dt><dd>{r.points ?? '—'}</dd></div>
              <div><dt>Updated</dt><dd>{r.updated.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</dd></div>
            </dl>
          </div>
        )}
        rowActions={r => (
          <Menu label={`Actions for ${r.key}`} placement="bottom-end" onPick={v => {
            if (v === 'delete') setIssues(all => all.filter(x => x.id !== r.id))
            toast({ text: v === 'copy' ? `Copied ${r.key}` : v === 'delete' ? `Deleted ${r.key}` : `Marked ${r.key} done` })
            if (v === 'done') setIssues(all => all.map(x => (x.id === r.id ? { ...x, status: 'Done' } : x)))
          }} items={[
            { value: 'done', label: 'Mark done', icon: <CheckCircle2 size={14} /> },
            { value: 'copy', label: 'Copy ID', icon: <Copy size={14} />, hint: 'C' },
            'divider',
            { value: 'delete', label: 'Delete', icon: <Trash2 size={14} />, danger: true },
          ]} trigger={t => <IconButton small label="Row actions" {...t}><MoreHorizontal size={16} /></IconButton>} />
        )}
        bulkActions={bulk}
        actions={<Button size="s" variant="primary" icon={<Plus size={14} />} onClick={() => toast({ text: 'New issue' })}>New issue</Button>}
        empty={{ title: 'No issues yet', body: 'Issues you capture from the popup, or sync from GitHub, show up here.', action: <Button size="s" icon={<Plus size={14} />}>New issue</Button> }}
      />
    </div>
  )
}
