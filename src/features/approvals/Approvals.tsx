import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronDown, Clock, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { db, type Approval } from '../../database/db'
import { Page, Section } from '../../app/Shell'
import { ago, useNow } from '../../app/format'
import { useApprovals } from '../../app/hooks'
import { useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, EmptyState, Menu, Pill, type Tone } from '../../ui'
import { currentWorkspace } from '../../core/workspace/scope'

/** Runs in the service worker, so closing this page can't cut a change off halfway. */
async function decide(id: string, decision: 'once' | 'hour' | 'deny') {
  const toast = useUi.getState().toast
  const r = await chrome.runtime.sendMessage({ type: 'devflow:decide', id, decision, workspace: currentWorkspace() }).catch(e => ({ ok: false, error: (e as Error).message }))
  if (!r?.ok) return toast({ text: r?.error ?? 'DevFlow’s background worker didn’t answer. Try again.', tone: 'error' })
  const a = r.approval as Approval
  if (a.status === 'done') toast({ text: (a.result as any)?.summary ?? 'Done' })
  else if (a.status === 'failed') toast({ text: a.error ?? 'That failed.', tone: 'error' })
  else if (a.status === 'expired') toast({ text: 'That request had expired. Nothing was changed.', tone: 'error' })
}

const STATUS: Record<Approval['status'], { text: string; tone: Tone }> = {
  waiting: { text: 'Waiting', tone: 'amber' }, running: { text: 'Running', tone: 'blue' }, done: { text: 'Done', tone: 'green' },
  denied: { text: 'Denied', tone: undefined }, expired: { text: 'Expired', tone: undefined }, failed: { text: 'Failed', tone: 'red' },
}

export function Approvals() {
  const route = useRoute()
  const waiting = useApprovals()
  const past = useLiveQuery(() => db.approvals.orderBy('at').reverse().filter(a => a.status !== 'waiting').limit(30).toArray(), []) ?? []
  const wanted = route.params.get('id')
  const sorted = [...waiting].sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted))
  return (
    <Page title="Approvals" icon={ShieldCheck} narrow>
      {sorted.length ? sorted.map(a => <ApprovalCard key={a.id} approval={a} />) : (
        <EmptyState art="approvals" title="Nothing is waiting">When an agent wants to change a project’s GitHub repo, your GitHub account or a connected Google service, it asks here first.</EmptyState>
      )}
      {past.length > 0 && (
        <Section title="Earlier">
          <div className="rows">{past.map(a => <PastRow key={a.id} approval={a} />)}</div>
        </Section>
      )}
    </Page>
  )
}

function Changes({ approval }: { approval: Approval }) {
  return (
    <ol className="approval-items">
      {approval.items.map((item, i) => (
        <li key={i}>
          <h3>{item.title}</h3>
          <dl>
            {item.details.map((d, n) => (
              <React.Fragment key={n}><dt>{d.label}</dt><dd>{d.code || d.text.length > 90 || d.text.includes('\n') ? <pre tabIndex={0}>{d.text}</pre> : d.text}</dd></React.Fragment>
            ))}
          </dl>
        </li>
      ))}
    </ol>
  )
}

/** The whole change, word for word, with the decision under it. */
export function ApprovalCard({ approval }: { approval: Approval }) {
  const [busy, setBusy] = useState<string | null>(null)
  const now = useNow(15_000)
  const minutes = Math.max(0, Math.ceil((Date.parse(approval.expiresAt) - now) / 60_000))
  const answer = async (d: 'once' | 'hour' | 'deny') => { setBusy(d); await decide(approval.id, d); setBusy(null) }
  return (
    <article className="card approval" aria-label={`${approval.agent} wants to change ${approval.repo}`}>
      <header>
        <p><strong>{approval.agent}</strong> wants to change <strong className={approval.projectId ? 'mono' : undefined}>{approval.repo}</strong></p>
        <span className="faint"><Clock size={12} />{minutes} min left</span>
      </header>
      <Changes approval={approval} />
      <footer>
        {approval.always && <p className="muted">This kind of change is asked about every time.</p>}
        <span className="page-spacer" />
        <Button variant="ghost" icon={<X size={14} />} disabled={!!busy} loading={busy === 'deny'} onClick={() => answer('deny')}>Deny</Button>
        <span className="split">
          <Button variant="primary" icon={<Check size={14} />} disabled={!!busy} loading={busy === 'once' || busy === 'hour'} onClick={() => answer('once')}>Allow once</Button>
          {!approval.always && (
            <Menu label="More ways to allow" placement="bottom-end" onPick={() => answer('hour')}
              items={[{ value: 'hour', label: approval.projectId ? 'Allow this kind in this project for 1 hour' : `Allow this kind in ${approval.repo} for 1 hour` }]}
              trigger={props => <Button variant="primary" className="split-more" aria-label="More ways to allow" disabled={!!busy} {...props}><ChevronDown size={14} /></Button>} />
          )}
        </span>
      </footer>
    </article>
  )
}

function PastRow({ approval: a }: { approval: Approval }) {
  return (
    <details className="fold">
      <summary className="row">
        <div className="row-main"><span className="row-title">{a.items[0].title}{a.items.length > 1 ? ` and ${a.items.length - 1} more` : ''}</span><span className="key hide-narrow">{a.repo}</span></div>
        <div className="row-meta"><span className="hide-narrow">{a.agent} · {ago(a.at)}</span><Pill tone={STATUS[a.status].tone}>{STATUS[a.status].text}</Pill></div>
      </summary>
      <div className="fold-body">
        {a.error && <p className="notice red"><TriangleAlert size={14} />{a.error}</p>}
        <Changes approval={a} />
      </div>
    </details>
  )
}
