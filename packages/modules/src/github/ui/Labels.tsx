import React, { useState } from 'react'
import { CalendarClock, Flag, MoreHorizontal, Pencil, Plus, RotateCcw, Tag, Trash2, CheckCircle2, ExternalLink } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import { labels as readLabels, milestones as readMilestones, readKey, type GhMilestone, type Label } from '@devflow/core/github/reads'
import { ago, plural } from '@devflow/kit/data/format'
import { repoAct } from '@devflow/kit/data/hooks'
import { confirmAction, openForm } from '@devflow/kit/forms/FormDialog'
import { setParams } from '@devflow/kit/routing/router'
import { Button, EmptyState, Ghost, IconButton, Menu, Pill, Segmented, useTicks, Paged } from '@devflow/ui'
import { LABELS, MILESTONES } from './samples'
import { useRead } from './useRead'

/* The repo's labels and milestones: what issues are sorted by. */

const SWATCHES = ['#d73a4a', '#e99695', '#f9d0c4', '#fbca04', '#fef2c0', '#0e8a16', '#c2e0c6', '#006b75', '#bfdadc', '#1d76db', '#c5def5', '#5319e7', '#d4c5f9', '#b60205', '#cfd3d7', '#ededed']

export function Labels({ project, snap }: { project: Project; snap: RepoSnapshot }) {
  const [tab, setTab] = useState<'labels' | 'milestones'>('labels')
  const labels = useRead(readKey(snap.repo, 'labels'), () => readLabels(snap.repo))
  const milestones = useRead(readKey(snap.repo, 'milestones'), () => readMilestones(snap.repo))
  const base = { projectId: project.id }
  const counts = new Map<string, number>()
  for (const i of snap.issues) if (i.state === 'open') for (const l of i.labels) counts.set(l.name, (counts.get(l.name) ?? 0) + 1)

  const labelForm = (l?: Label) => openForm({
    title: l ? `Edit label ${l.name}` : 'New label', submitLabel: l ? 'Save' : 'Create label', icon: <Tag size={16} />,
    fields: [
      { key: 'name', label: 'Name', required: true, initial: l?.name ?? '' },
      { key: 'description', label: 'Description', initial: l?.description ?? '' },
      { key: 'color', label: 'Colour', type: 'color', swatches: SWATCHES, initial: l ? `#${l.color}` : SWATCHES[Math.floor(Math.random() * SWATCHES.length)] },
    ],
    onSubmit: async v => {
      const ok = l
        ? await repoAct('label.edit', { ...base, name: l.name, ...(v.name !== l.name ? { to: v.name } : {}), color: v.color, description: v.description })
        : await repoAct('label.create', { ...base, name: v.name, color: v.color, description: v.description })
      if (!ok) return 'GitHub didn’t accept it.'
      labels.reload()
    },
  })
  const milestoneForm = (m?: GhMilestone) => openForm({
    title: m ? `Edit ${m.title}` : 'New milestone', submitLabel: m ? 'Save' : 'Create milestone', icon: <Flag size={16} />,
    fields: [
      { key: 'title', label: 'Title', required: true, initial: m?.title ?? '' },
      { key: 'due', label: 'Due', type: 'date', initial: m?.due?.slice(0, 10) ?? '' },
      { key: 'description', label: 'Description', type: 'textarea', initial: m?.description ?? '' },
    ],
    onSubmit: async v => {
      const due = v.due || null
      const ok = m
        ? await repoAct('milestone.edit', { ...base, number: m.number, title: v.title, description: v.description, due })
        : await repoAct('milestone.create', { ...base, title: v.title, description: v.description, ...(due ? { due } : {}) })
      if (!ok) return 'GitHub didn’t accept it.'
      milestones.reload()
    },
  })

  const add = (first = false) => <Button small={!first} variant={first ? 'primary' : undefined} icon={<Plus size={14} />} onClick={() => (tab === 'labels' ? labelForm() : milestoneForm())}>{tab === 'labels' ? 'New label' : 'New milestone'}</Button>
  const labelTicks = useTicks({ items: labels.data ?? [], loading: !labels.data, idOf: l => l.name, noun: ['label', 'labels'], name: `${snap.repo.split('/')[1]} labels`, table: { Name: l => l.name, Colour: l => `#${l.color}`, Description: l => l.description ?? '', 'Open issues': l => counts.get(l.name) ?? 0 } })
  const milestoneTicks = useTicks({ items: milestones.data ?? [], loading: !milestones.data, idOf: m => String(m.number), noun: ['milestone', 'milestones'], name: `${snap.repo.split('/')[1]} milestones`, table: { Title: m => m.title, State: m => m.state, Due: m => m.due?.slice(0, 10) ?? '', Open: m => m.open, Closed: m => m.closed, Link: m => m.url } })
  // The open ones first.
  const goals = [...(milestones.data ?? MILESTONES)].sort((a, b) => Number(a.state === 'closed') - Number(b.state === 'closed'))
  return (
    <div className="stack">
      <div className="toolbar">
        {tab === 'labels' ? labelTicks.all : milestoneTicks.all}
        <Segmented size="s" label="Show" value={tab} onChange={setTab} options={[
          { value: 'labels', label: <>Labels{labels.data && <span className="tab-count">{labels.data.length}</span>}</> },
          { value: 'milestones', label: <>Milestones{milestones.data && <span className="tab-count">{milestones.data.filter(m => m.state === 'open').length}</span>}</> },
        ]} />
        <span className="page-spacer" />
        {snap.canPush && add()}
      </div>
      {tab === 'labels' ? (
        labels.error ? <p className="notice amber">{labels.error}</p> : <Ghost on={!labels.data}>{labels.data && !labels.data.length ? <EmptyState art="repo" title="No labels" actions={snap.canPush && add(true)}>Like bug, feature or question.</EmptyState> : (
          <div className="stack"><Paged items={labels.data ?? LABELS} noun={['label', 'labels']}>{page => <div className="rows">{page.map(l => (
            <div key={l.name} className="row gh-row">
              <button type="button" className="row-open" aria-label={`Open issues labelled ${l.name}`} onClick={() => setParams({ show: 'issues' })} />
              {labelTicks.box(l)}
              <span className="gh-label gh-label-big" style={{ ['--label' as string]: `#${l.color}` }}><i className="gh-label-dot" style={{ background: `#${l.color}` }} /><span className="fade-end">{l.name}</span></span>
              <div className="gh-main"><span className="faint">{l.description}</span></div>
              <div className="row-meta">{counts.get(l.name) ? <span className="muted">{plural(counts.get(l.name)!, 'open issue')}</span> : null}</div>
              {snap.canPush && <Menu<'edit' | 'delete'> label={`More for ${l.name}`} placement="bottom-end" onPick={v => v === 'edit' ? labelForm(l)
                : confirmAction(`Delete label ${l.name}?`, 'It is removed from every issue and pull request.', 'Delete label', async () => { if (await repoAct('label.delete', { ...base, name: l.name })) labels.reload() })}
                items={[{ value: 'edit', label: 'Edit…', icon: <Pencil size={14} /> }, { value: 'delete', label: 'Delete…', icon: <Trash2 size={14} />, danger: true }]}
                trigger={p => <IconButton small label={`More for ${l.name}`} {...p}><MoreHorizontal size={16} /></IconButton>} />}
            </div>))}</div>}</Paged>{labelTicks.dock}</div>
        )}</Ghost>
      ) : (
        milestones.error ? <p className="notice amber">{milestones.error}</p> : <Ghost on={!milestones.data}>{milestones.data && !milestones.data.length ? <EmptyState art="repo" title="No milestones" actions={snap.canPush && add(true)}>Group issues toward a goal.</EmptyState> : (
          <div className="stack"><Paged items={goals} noun={['milestone', 'milestones']}>{page => <div className="rows">{page.map(m => {
            const total = m.open + m.closed, pct = total ? Math.round((m.closed / total) * 100) : 0
            const late = m.state === 'open' && m.due && Date.parse(m.due) < Date.now()
            return (
              <div key={m.number} className="row gh-row gh-milestone">
                {milestoneTicks.box(m)}
                <Flag size={16} className={m.state === 'open' ? 'gh-open' : 'gh-done'} />
                <div className="gh-main">
                  <span className="row-title">{m.title}</span>
                  <span className="faint">{m.due ? <><CalendarClock size={12} /> {late ? 'was due' : 'due'} {new Date(m.due).toLocaleDateString()}</> : 'No due date'}{m.state === 'closed' && ' · closed'}</span>
                </div>
                <div className="row-meta"><span className="progress-inline"><progress max={100} value={pct} aria-label={`${m.title}: ${pct}% done`} /><span className="num">{pct}%</span></span><span className="muted">{m.open} open · {m.closed} closed</span>{late && <Pill tone="red">Late</Pill>}</div>
                <Menu<'edit' | 'toggle' | 'github' | 'delete'> label={`More for ${m.title}`} placement="bottom-end" onPick={v => {
                  if (v === 'edit') milestoneForm(m)
                  else if (v === 'github') window.open(m.url, '_blank', 'noopener')
                  else if (v === 'toggle') void repoAct('milestone.edit', { ...base, number: m.number, title: m.title, state: m.state === 'open' ? 'closed' : 'open' }).then(ok => ok && milestones.reload())
                  else confirmAction(`Delete ${m.title}?`, 'Its issues stay, without a milestone.', 'Delete milestone', async () => { if (await repoAct('milestone.delete', { ...base, number: m.number, title: m.title })) milestones.reload() })
                }} items={[
                  { value: 'github', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
                  ...(snap.canPush ? [
                    { value: 'edit' as const, label: 'Edit…', icon: <Pencil size={14} /> },
                    { value: 'toggle' as const, label: m.state === 'open' ? 'Close' : 'Open again', icon: m.state === 'open' ? <CheckCircle2 size={14} /> : <RotateCcw size={14} /> },
                    'divider' as const,
                    { value: 'delete' as const, label: 'Delete…', icon: <Trash2 size={14} />, danger: true },
                  ] : []),
                ]} trigger={p => <IconButton small label={`More for ${m.title}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
              </div>
            )
          })}</div>}</Paged>{milestoneTicks.dock}</div>
        )}</Ghost>
      )}
      <p className="toolbar-note">Checked {ago(snap.at)}.</p>
    </div>
  )
}
