import React from 'react'
import { ExternalLink, KeyRound, MoreHorizontal, Package, RotateCcw, ScanSearch, ShieldCheck, ShieldOff } from 'lucide-react'
import type { Project } from '../../core/model/schemas'
import type { RepoSnapshot } from '../../core/github/repo'
import { readKey } from '../../core/github/reads'
import { alerts, type Alert, type AlertKind } from '../../core/github/safety'
import { ago } from '../../app/format'
import { repoAct } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { setParam, useRoute } from '../../app/router'
import { Button, EmptyState, Ghost, IconButton, Menu, Pill, Segmented, type Tone, useTicks } from '../../ui'
import { ALERTS } from './samples'
import { ScopeNotice } from './ScopeNotice'
import { useRead } from './useRead'

const KIND: Record<AlertKind, { name: string; icon: typeof Package }> = { dependency: { name: 'Dependencies', icon: Package }, code: { name: 'Code scanning', icon: ScanSearch }, secret: { name: 'Leaked secrets', icon: KeyRound } }
const TONE: Record<string, Tone> = { critical: 'red', high: 'red', error: 'red', medium: 'amber', moderate: 'amber', warning: 'amber' }
const word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')

/** What GitHub found wrong: vulnerable dependencies, problems in the code, secrets that were committed. The worst first. */
export function Security({ project, snap }: { project: Project; snap: RepoSnapshot }) {
  const closed = useRoute().params.get('state') === 'closed'
  const r = useRead(readKey(snap.repo, 'alerts'), () => alerts(snap.repo))
  const all = r.data?.items ?? ALERTS, list = all.filter(a => a.open !== closed), off = Object.keys(r.data?.off ?? {}) as AlertKind[]
  const enable = () => openForm({
    title: 'Turn on Dependabot alerts?', description: 'GitHub watches this repo’s dependencies and tells you when one has a known vulnerability.', submitLabel: 'Turn on', icon: <ShieldCheck size={16} />,
    fields: [{ key: 'fixes', label: 'Open pull requests that fix them', type: 'checkbox', initial: 'true' }],
    onSubmit: async v => { if (!(await repoAct('alert.enable', { projectId: project.id, fixes: v.fixes === 'true' }))) return 'GitHub didn’t accept it.'; r.reload() },
  })
  const dismiss = (a: Alert) => openForm({
    title: `Dismiss alert #${a.number}`, description: a.title, submitLabel: 'Dismiss', danger: true, icon: <ShieldOff size={16} />,
    fields: [
      { key: 'reason', label: 'Why', type: 'select', initial: 'wont_fix', options: [{ value: 'wont_fix', label: 'Won’t fix' }, { value: 'false_positive', label: 'False alarm' }, { value: 'used_in_tests', label: a.kind === 'dependency' ? 'The vulnerable part isn’t used' : 'Only used in tests' }, ...(a.kind === 'code' ? [] : [{ value: 'fixed', label: a.kind === 'secret' ? 'The secret was revoked' : 'A fix is on its way' }])] },
      { key: 'comment', label: 'Comment', hint: 'For whoever looks at it later.' },
    ],
    onSubmit: async v => { if (!(await repoAct('alert.close', { projectId: project.id, kind: a.kind, number: a.number, reason: v.reason, ...(v.comment ? { comment: v.comment } : {}) }))) return 'GitHub didn’t accept it.'; r.reload() },
  })
  const ticks = useTicks<Alert>({ items: r.data ? list : [], loading: !r.data, idOf: a => `${a.kind}${a.number}`, noun: ['alert', 'alerts'], name: `${project.name} alerts`, table: { Alert: a => a.title, Kind: a => KIND[a.kind].name, Severity: a => a.severity, What: a => a.what ?? '', Where: a => a.where ?? '', 'Fixed in': a => a.fixedIn ?? '', Found: a => new Date(a.at), State: a => (a.open ? 'open' : a.closedAs ?? 'closed'), Link: a => a.url } })
  if (r.error) return <p className="notice amber">{r.error}</p>
  return (
    <div className="stack">
      <ScopeNotice scope="security_events" />
      <div className="toolbar">
        {ticks.all}
        <Segmented size="s" label="Show" value={closed ? 'closed' : 'open'} onChange={v => setParam('state', v === 'open' ? null : v)} options={[{ value: 'open', label: <>Open{r.data && <span className="tab-count">{all.filter(a => a.open).length}</span>}</> }, { value: 'closed', label: 'Closed' }]} />
        <span className="page-spacer" />
        {snap.canPush && off.includes('dependency') && <Button small icon={<ShieldCheck size={14} />} onClick={enable}>Turn on Dependabot alerts</Button>}
      </div>
      <Ghost on={!r.data}>{!list.length ? r.data && <EmptyState art="approvals" title={off.length === 3 ? 'Security alerts are off' : closed ? 'Nothing was closed' : 'No open alerts'}>
        {off.length === 3 ? 'GitHub can watch the dependencies, the code and leaked secrets of this repo.' : closed ? 'Fixed and dismissed alerts show up here.' : `GitHub looked at ${(Object.keys(KIND) as AlertKind[]).filter(k => !off.includes(k)).map(k => KIND[k].name.toLowerCase()).join(', ')}.`}</EmptyState> : (
        <div className="stack"><div className="rows">{list.map(a => {
          const Icon = KIND[a.kind].icon
          return (
            <div key={`${a.kind}${a.number}`} className="row gh-row">
              <button type="button" className="row-open" aria-label={`Open ${a.title} on GitHub`} onClick={() => window.open(a.url, '_blank', 'noopener')} />
              {ticks.box(a)}
              <Icon size={16} className="gh" />
              <div className="gh-main"><span className="row-title">{a.title}</span><span className="faint">{[KIND[a.kind].name, a.what, a.where].filter(Boolean).join(' · ')}</span></div>
              <div className="row-meta">
                {a.fixedIn && a.open && <span>Fixed in {a.fixedIn}</span>}
                {a.open ? <Pill tone={TONE[a.severity]}>{word(a.severity)}</Pill> : <Pill>{word(a.closedAs ?? 'closed')}</Pill>}
                <span>{ago(a.at)}</span>
              <Menu<'github' | 'close' | 'reopen'> label={`More for alert ${a.number}`} placement="bottom-end" onPick={v => {
                if (v === 'github') window.open(a.url, '_blank', 'noopener')
                else if (v === 'close') dismiss(a)
                else void repoAct('alert.reopen', { projectId: project.id, kind: a.kind, number: a.number }).then(ok => ok && r.reload())
              }} items={[
                { value: 'github', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
                // One that was fixed can't be opened again, only one somebody dismissed.
                ...(!snap.canPush || a.closedAs === 'fixed' || a.closedAs === 'auto_dismissed' ? [] : [a.open ? { value: 'close' as const, label: 'Dismiss…', icon: <ShieldOff size={14} />, danger: true } : { value: 'reopen' as const, label: 'Open again', icon: <RotateCcw size={14} /> }]),
              ]} trigger={p => <IconButton small label={`More for alert ${a.number}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
              </div>
            </div>)
        })}</div>{ticks.dock}</div>)}
        {r.data && off.length > 0 && off.length < 3 && <p className="faint">Not on for this repo: {off.map(k => KIND[k].name.toLowerCase()).join(', ')}.</p>}
      </Ghost>
    </div>
  )
}
