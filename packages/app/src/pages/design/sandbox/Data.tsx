import React from 'react'
import { useState } from 'react'
import { Section } from './parts'
import { Pill, AiBadge, TaskCheck, Avatar, Ghost, StatCard, Card, CardHeader, Menu, IconButton, CardBody, CardFooter, Button } from '@devflow/ui'
import { TableDemo } from '../TableDemo'
import { FolderKanban, MoreHorizontal, Rocket, Zap } from 'lucide-react'

/** A smooth line through points, for the sparklines (one series: the accent; no legend needed). */
function Sparkline({ points, fill = true, tone = 'var(--chart)' }: { points: number[]; fill?: boolean; tone?: string }) {
  const w = 160
  const h = 44
  const max = Math.max(...points)
  const min = Math.min(...points)
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, h - 4 - ((p - min) / (max - min || 1)) * (h - 8)])
  const d = xy.map(([x, y], i) => {
    if (!i) return `M${x},${y}`
    const [px, py] = xy[i - 1]
    const cx = (px + x) / 2
    return `C${cx},${py} ${cx},${y} ${x},${y}`
  }).join(' ')
  const id = React.useId().replace(/:/g, '')
  return (
    <svg className="sparkline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={tone} stopOpacity="0.35" /><stop offset="1" stopColor={tone} stopOpacity="0" /></linearGradient></defs>
      {fill && <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />}
      <path d={d} fill="none" stroke={tone} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Lists, tables, tabs and cards. */
export function Data() {
  const [tab, setTab] = useState('tasks')

  return (
    <>
      <Section id="ds-lists" title="Lists" description="Rows: the check, the title at full contrast, meta on the right in muted text. Hover lifts the row; the whole row is the target.">
        <div className="ds-grid ds-cards">
          <div className="rows">
            {[
              { t: 'Field-level merge for sync conflicts', st: 'In Progress', meta: <Pill tone="amber">Due Fri</Pill>, who: 'octocat' },
              { t: 'Write AGENTS.md generator', st: 'Done', meta: <AiBadge />, who: null },
              { t: 'Review PR #88: popup capture', st: 'Todo', meta: <Pill tone="red">Overdue</Pill>, who: 'octocat' },
              { t: 'Retry with backoff on 422 from GitHub', st: 'In Review', meta: <span className="muted">DF-142</span>, who: null },
            ].map(r => (
              <div key={r.t} className="row">
                <TaskCheck status={r.st} title={r.t} onToggle={() => {}} />
                <span className="row-main"><span className="row-title">{r.t}</span></span>
                <span className="row-meta">{r.meta}<Avatar login={r.who} /></span>
              </div>
            ))}
          </div>
          <Ghost>
            <div className="rows">
              {['Show the changes of a pull request', 'Keep the list where it was', 'Sort by date'].map(t => (
                <div key={t} className="row"><TaskCheck status="Todo" title={t} onToggle={() => {}} /><span className="row-main"><span className="row-title">{t}</span></span><span className="row-meta"><Pill>Todo</Pill><Avatar login={null} /></span></div>
              ))}
            </div>
          </Ghost>
        </div>
      </Section>

      <Section id="ds-tables" title="Tables" description="DataTable: search, filters with counts, sorting, paging, grouping, expandable rows, selection (shift-click for a range) with bulk actions and a dock, column and density options, table or cards, CSV and JSON export, and every state. Keys: ↑ ↓ move, Enter opens, Space ticks, Esc clears.">
        <TableDemo />
      </Section>

      <Section id="ds-tabs" title="Tabs" description="Sections of one thing (a project). Links, so each tab has its own address; a count when it helps.">
        <nav className="tabs" aria-label="Example sections">
          {[['tasks', 'Tasks', 12], ['board', 'Board'], ['bugs', 'Bugs', 3], ['notes', 'Notes'], ['time', 'Time']].map(([id, label, n]) => (
            <a key={id as string} href="#" aria-current={tab === id ? 'page' : undefined} onClick={e => { e.preventDefault(); setTab(id as string) }}>
              {label}{n ? <span className="key">{n}</span> : null}
            </a>
          ))}
        </nav>
      </Section>

      <Section id="ds-cards" title="Cards" description="Everything about one thing. Default, raised (the most interactive), feature (seen first), sunk and outline.">
        <div className="ds-grid ds-stats">
          <StatCard variant="feature" label="Tasks done this week" value="24" change={17} hint="vs last week"><Sparkline points={[3, 5, 4, 8, 6, 9, 7, 12, 10, 14]} /></StatCard>
          <StatCard label="Open bugs" value="8" change={-12} good="down" hint="2 critical"><Sparkline points={[12, 11, 13, 10, 9, 10, 8]} fill={false} /></StatCard>
          <StatCard label="Time tracked" value="8.49" unit="h" change={24}><Sparkline points={[2, 4, 3, 6, 5, 7, 8]} fill={false} /></StatCard>
          <StatCard label="Agent actions" value="10.4" unit="/day" change={10} href="#/activity"><Sparkline points={[5, 6, 5, 8, 9, 8, 11]} fill={false} tone="var(--green)" /></StatCard>
        </div>
        <div className="ds-grid ds-cards">
          <Card>
            <CardHeader icon={<FolderKanban size={18} />} title="DevFlow v2" description="GitHub-backed rewrite with the agent API"
              actions={<Menu label="Project actions" onPick={() => {}} items={[{ value: 'edit', label: 'Rename' }, { value: 'archive', label: 'Archive' }, 'divider', { value: 'del', label: 'Delete', danger: true }]}
                trigger={p => <IconButton small label="Project actions" {...p}><MoreHorizontal size={16} /></IconButton>} />} />
            <CardBody><p className="muted">12 open tasks · 3 bugs · next milestone in 20 days.</p></CardBody>
            <CardFooter><Button size="s" variant="ghost">Board</Button><Button size="s" variant="primary">Open</Button></CardFooter>
          </Card>
          <Card variant="raised">
            <CardHeader icon={<Rocket size={18} />} title="Public beta" description="Milestone · due Jan 12" href="#/roadmap" />
            <CardBody><div className="ds-meter"><span style={{ width: '64%' }} /></div><p className="muted">16 of 25 tasks done</p></CardBody>
          </Card>
          <Card variant="feature">
            <CardHeader icon={<Zap size={18} />} title="Focus session" description="25 minutes, no notifications" />
            <CardBody><span style={{ font: 'var(--t-display)' }}>18:42</span></CardBody>
          </Card>
          <Card variant="sunk"><CardHeader title="Sunk" description="A pocket inside another surface: a table you scan less, a progress track." level={3} /></Card>
          <Card variant="outline"><CardHeader title="Outline" description="Secondary groups that need an edge but no weight." level={3} /></Card>
        </div>
      </Section>
    </>
  )
}
