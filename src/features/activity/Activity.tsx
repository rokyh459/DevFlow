import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { History, Bot, Check, X, Undo2, GitBranch, Trash2, RotateCcw, AlertTriangle, RefreshCw, FileWarning, ShieldAlert } from 'lucide-react'
import { db, type AgentRun } from '../../database/db'
import { decideRun, undoRun } from '../../core/actions/registry'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord, type EntityType } from '../../core/model/schemas'
import { Page, ago } from '../../app/Shell'
import { act, useMembers } from '../../app/hooks'
import { useUi } from '../../app/state'
import { href } from '../../app/router'
import { requestSync } from '../../core/sync/client'
import { AiBadge, Avatar, Button, ButtonLink, EmptyState, Pill, Segmented, Skeleton } from '../../ui'

/** Activity: who changed what (people, agents, the repo), and the agent run log with approve/undo. */
export function Activity() {
  const ws = useUi(s => s.workspaceId)
  const [view, setView] = useState<'all' | 'agents'>('all')
  const activity = useLiveQuery(() => (ws ? db.activity.where('workspaceId').equals(ws).reverse().sortBy('at').then(a => a.slice(0, 200)) : []), [ws])
  const runs = useLiveQuery(() => (ws ? db.agentRuns.where('workspaceId').equals(ws).reverse().sortBy('at').then(a => a.slice(0, 100)) : []), [ws])
  const pending = runs?.filter(r => r.status === 'pending') ?? []

  return (
    <Page title="Activity" subtitle="Every change in this workspace, from you, teammates, AI agents and the data repo."
      actions={<>
        <Segmented label="Show" value={view} onChange={setView} options={[{ value: 'all', label: 'Everything' }, { value: 'agents', label: <>Agents {pending.length > 0 && <span className="key" style={{ color: 'var(--accent-text)' }}>{pending.length}</span>}</> }]} />
        <ButtonLink href={href('trash')} icon={<Trash2 size={14} />}>Trash</ButtonLink>
      </>}>
      {pending.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Waiting for your approval <span className="count">{pending.length}</span></h2></div>
          <div className="rows">{pending.map(r => <RunRow key={r.id} run={r} />)}</div>
        </section>
      )}
      {view === 'agents' ? (
        !runs ? <Skeleton /> : (
          <section className="section">
            <div className="section-head"><h2>Agent runs</h2></div>
            <div className="rows">{runs.filter(r => r.status !== 'pending').map(r => <RunRow key={r.id} run={r} />)}</div>
            {!runs.length && <AgentHowTo />}
          </section>
        )
      ) : !activity ? <Skeleton /> : activity.length ? (
        <ol className="feed">
          {activity.map(a => (
            <li key={a.id}>
              {a.via === 'agent' ? <span className="feed-icon"><Bot size={14} /></span> : a.via === 'repo' ? <span className="feed-icon"><GitBranch size={14} /></span> : <Avatar login={a.actor} />}
              <span className="feed-text">
                <strong>{a.via === 'agent' ? `Agent${a.actor ? ` for @${a.actor}` : ''}` : a.via === 'repo' && !a.actor ? 'Data repo' : a.actor ? `@${a.actor}` : 'You'}</strong>{' '}
                <span>{lower(a.summary)}</span>
              </span>
              <time className="faint" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{ago(a.at)}</time>
            </li>
          ))}
        </ol>
      ) : <EmptyState icon={<History size={18} />} title="No activity yet">Changes you, your team and agents make show up here, newest first.</EmptyState>}
    </Page>
  )
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

function RunRow({ run }: { run: AgentRun }) {
  const toast = useUi(s => s.toast)
  const [open, setOpen] = useState(false)
  const tone = run.status === 'done' ? 'green' : run.status === 'failed' || run.status === 'rejected' ? 'red' : run.status === 'pending' ? 'amber' : undefined
  const guard = (fn: () => Promise<unknown>, ok: string) => fn().then(() => toast({ text: ok })).catch(e => toast({ text: e.message, tone: 'error' }))
  return (
    <div className="run">
      <div className="row">
        <button className="row-open" aria-expanded={open} aria-label={`Details of ${run.summary}`} onClick={() => setOpen(o => !o)} />
        <AiBadge />
        <div className="row-main"><span className="row-title">{run.summary}</span><span className="key hide-narrow">{run.action}</span></div>
        <div className="row-meta">
          <Pill tone={tone}>{run.status}</Pill>
          <span className="hide-narrow">{ago(run.at)}</span>
          {run.status === 'pending' && <>
            <Button small icon={<X size={12} />} onClick={() => guard(() => decideRun(run.id, false), 'Rejected')}>Reject</Button>
            <Button small variant="primary" icon={<Check size={12} />} onClick={() => guard(() => decideRun(run.id, true), 'Approved and applied')}>Approve</Button>
          </>}
          {run.status === 'done' && run.changes.length > 0 && <Button small icon={<Undo2 size={12} />} onClick={() => guard(() => undoRun(run.id), 'Undone')}>Undo</Button>}
        </div>
      </div>
      {open && (
        <div className="run-detail">
          {run.error && <p className="notice red"><AlertTriangle size={14} />{run.error}</p>}
          <span className="label">Input</span>
          <pre>{JSON.stringify(run.input, null, 2)}</pre>
          {run.changes.length > 0 && <><span className="label">Changed</span><pre>{run.changes.map(c => `${c.after ? (c.before ? '~' : '+') : '-'} ${c.table}/${c.id}`).join('\n')}</pre></>}
        </div>
      )}
    </div>
  )
}

/** How agents get in. In Settings (`others`), the MCP setup is shown above it, so only the other routes are listed. */
export function AgentHowTo({ others = false }: { others?: boolean }) {
  return (
    <div className="card howto">
      <h3>{others ? 'Other ways in' : 'Ways an agent can work in DevFlow'}</h3>
      <ol>
        {!others && <li><strong>DevFlow MCP</strong> (recommended): run <code>npx devflow-chrome-mcp install</code> once (see <a href={href('settings')}>Settings → AI agents</a>). Your agent gets tools like <code>task_create</code> and <code>query</code>; changes appear instantly.</li>}
        <li><strong>Through the data repo</strong> (no setup, works with Chrome closed): any agent with git reads <code>AGENTS.md</code> in the repo and edits the files. DevFlow checks and pulls them on the next sync.</li>
        <li><strong>Browser automation</strong> (Chrome DevTools MCP, Playwright): open this page and run <code>await devflow.help()</code>.</li>
      </ol>
      {!others && <p className="muted">Turn on “Approve destructive agent actions” in Settings to review deletes before they happen.</p>}
    </div>
  )
}

/** Sync: the connection's state, conflicts to resolve, and repo edits DevFlow refused. */
export function SyncPage() {
  const ws = useUi(s => s.workspaceId)
  const config = useLiveQuery(() => (ws ? db.syncConfig.get(ws) : undefined), [ws])
  const conflicts = useLiveQuery(() => (ws ? db.conflicts.where('workspaceId').equals(ws).toArray() : []), [ws])
  const rejected = useLiveQuery(() => (ws ? db.rejected.where('workspaceId').equals(ws).reverse().sortBy('at') : []), [ws])
  const [busy, setBusy] = useState(false)
  const toast = useUi(s => s.toast)
  const syncNow = async () => {
    if (!ws) return
    setBusy(true)
    const r = await requestSync(ws)
    setBusy(false)
    if (r.ok) toast({ text: r.result.pushed || r.result.pulled ? `Synced: ${r.result.pulled} in, ${r.result.pushed} out` : 'Already up to date' })
    else toast({ text: r.error, tone: 'error' })
  }

  if (config === undefined) return <Page title="Sync"><Skeleton /></Page>
  if (!config) {
    return (
      <Page title="Sync">
        <EmptyState icon={<GitBranch size={18} />} title="Not connected to GitHub" actions={<Button variant="primary" onClick={() => (location.hash = '#/settings')}>Set up in Settings</Button>}>
          Connect a private GitHub repo to back up this workspace, use it on other devices and share it with a team.
        </EmptyState>
      </Page>
    )
  }

  return (
    <Page title="Sync" subtitle={<>Backed up to <a href={`https://github.com/${config.owner}/${config.repo}`} target="_blank" rel="noreferrer" className="mono">{config.owner}/{config.repo}</a> ({config.branch}){config.lastSyncAt ? `, last synced ${ago(config.lastSyncAt)}` : ''}.</>}
      actions={<Button variant="primary" icon={<RefreshCw size={14} className={busy ? 'spin' : ''} />} disabled={busy} onClick={syncNow}>{busy ? 'Syncing…' : 'Sync now'}</Button>}>
      {config.lastError && <div className="notice red"><AlertTriangle size={15} /><div><strong>Last sync failed.</strong> {config.lastError}</div></div>}

      <section className="section">
        <div className="section-head"><h2>Conflicts <span className="count">{conflicts?.length ?? 0}</span></h2></div>
        {conflicts?.length ? conflicts.map(c => <ConflictCard key={c.id} conflict={c} />) : (
          <p className="muted">No conflicts. When you and someone else change the same field before syncing, DevFlow keeps your version and asks you here.</p>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Rejected changes <span className="count">{rejected?.length ?? 0}</span></h2>
          {!!rejected?.length && <Button small variant="quiet" onClick={() => db.rejected.where('workspaceId').equals(ws!).delete()}>Clear all</Button>}
        </div>
        {rejected?.length ? (
          <div className="rows">
            {rejected.map(r => (
              <details key={r.id} className="rejected">
                <summary className="row">
                  {r.kind === 'permission' ? <ShieldAlert size={14} style={{ color: 'var(--amber)' }} /> : <FileWarning size={14} style={{ color: 'var(--amber)' }} />}
                  <div className="row-main"><span className="row-title mono">{r.path}</span></div>
                  <div className="row-meta">
                    <Pill tone="amber">{r.kind === 'permission' ? 'Needs an admin' : 'Invalid file'}</Pill>
                    {r.author && <span>@{r.author}</span>}
                    <span>{ago(r.at)}</span>
                  </div>
                </summary>
                <pre>{r.reason}</pre>
                <div className="rejected-actions">
                  {r.kind === 'permission' && r.record != null && (
                    <Button small variant="primary" onClick={() => act('rejected.accept', { id: r.id })}>Accept change</Button>
                  )}
                  <Button small variant="quiet" onClick={() => act('rejected.dismiss', { id: r.id }, { quiet: true })}>Dismiss</Button>
                </div>
              </details>
            ))}
          </div>
        ) : (
          <p className="muted">
            Repo edits DevFlow didn’t apply appear here: files that don’t match the schema, and changes from people whose role doesn’t
            allow them (an admin can accept those).
          </p>
        )}
      </section>
    </Page>
  )
}

function ConflictCard({ conflict }: { conflict: { id: string; type: EntityType; recordId: string; field: string; local: unknown; remote: unknown } }) {
  const record = useLiveQuery(() => db.entityTable(conflict.type).get(conflict.recordId), [conflict.recordId]) as EntityRecord | undefined
  const title = record ? String((record as any)[ENTITY_META[conflict.type].titleField] ?? '') : conflict.recordId
  const show = (v: unknown) => (typeof v === 'string' ? v || '(empty)' : JSON.stringify(v))
  return (
    <div className="card conflict">
      <p><span className="muted">{ENTITY_META[conflict.type].label}</span> <strong>{title}</strong> · <span className="mono">{conflict.field}</span></p>
      <div className="conflict-sides">
        <div><span className="label">Yours</span><pre>{show(conflict.local)}</pre><Button small onClick={() => act('conflict.resolve', { id: conflict.id, pick: 'local' })}>Keep yours</Button></div>
        <div><span className="label">From the repo</span><pre>{show(conflict.remote)}</pre><Button small onClick={() => act('conflict.resolve', { id: conflict.id, pick: 'remote' })}>Use theirs</Button></div>
      </div>
    </div>
  )
}

/** Trash: everything moved to Trash, restorable. */
export function Trash() {
  const ws = useUi(s => s.workspaceId)
  const items = useLiveQuery(async () => {
    if (!ws) return []
    const all: { type: EntityType; record: EntityRecord }[] = []
    for (const type of ENTITY_TYPES) {
      if (type === 'comment' || type === 'timeEntry') continue
      const rows = await db.entityTable(type).where('workspaceId').equals(ws).filter(r => !!r.deletedAt).toArray()
      all.push(...rows.map(record => ({ type, record })))
    }
    return all.sort((a, b) => String(b.record.deletedAt).localeCompare(String(a.record.deletedAt)))
  }, [ws])
  return (
    <Page title="Trash" subtitle="Deleted items stay here, and in the data repo, until you restore them.">
      {!items ? <Skeleton /> : items.length ? (
        <div className="rows">
          {items.map(({ type, record }) => (
            <div key={record.id} className="row">
              <Trash2 size={14} className="faint" />
              <div className="row-main"><span className="row-title">{String((record as any)[ENTITY_META[type].titleField])}</span><span className="key">{ENTITY_META[type].label}</span></div>
              <div className="row-meta">
                <span className="hide-narrow">{ago(record.deletedAt!)}</span>
                <Button small icon={<RotateCcw size={12} />} onClick={() => act(`${type}.restore`, { id: record.id })}>Restore</Button>
              </div>
            </div>
          ))}
        </div>
      ) : <EmptyState icon={<Trash2 size={18} />} title="Trash is empty">Anything you delete lands here first, so mistakes are one click from undone.</EmptyState>}
    </Page>
  )
}

export { useMembers }
