import React, { useRef, useState } from 'react'
import {
  ArrowRight, Bell, Bug, Calendar, Copy, Download, FolderKanban, Github, Globe, Lock, MoreHorizontal, Plus, Rocket, Settings, Sparkles, Trash2, Users, Zap,
} from 'lucide-react'
import { Page } from '../../app/Shell'
import { useUi } from '../../app/state'
import {
  Button, ButtonLink, Card, CardBody, CardFooter, CardHeader, Checkbox, CheckboxGroup, ColorField, ConfirmModal, DateField, Dropdown, Field,
  FileField, IconButton, Input, Kbd, Menu, Modal, NumberField, PasswordField, Pill, RadioGroup, ScrollArea, SearchField, Segmented, Slider,
  StatCard, Switch, TagInput, TextArea, Tooltip,
} from '../../ui'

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

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="ds-section" aria-labelledby={id}>
      <header className="ds-head">
        <h2 id={id}>{title}</h2>
        <p className="muted">{description}</p>
      </header>
      {children}
    </section>
  )
}

const Swatch = ({ name, v }: { name: string; v: string }) => (
  <div className="ds-swatch"><span style={{ background: `var(${v})` }} /><strong>{name}</strong><code>{v}</code></div>
)

const PROJECTS = ['DevFlow v2', 'Billing service', 'Personal site', 'Mobile app', 'Docs site', 'Design system', 'Data pipeline', 'Marketing site', 'Internal tools', 'Analytics']

export function DesignSystem() {
  const [modal, setModal] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [project, setProject] = useState<string | null>('DevFlow v2')
  const [status, setStatus] = useState<string | null>(null)
  const [labels, setLabels] = useState<string[]>(['bug', 'ui'])
  const [assignee, setAssignee] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [titleError, setTitleError] = useState(false)
  const [estimate, setEstimate] = useState<number | null>(3)
  const [effort, setEffort] = useState(40)
  const [notify, setNotify] = useState(true)
  const [agree, setAgree] = useState(false)
  const [metrics, setMetrics] = useState<string[]>(['time'])
  const [visibility, setVisibility] = useState<string | null>('team')
  const [plan, setPlan] = useState<string | null>('list')
  const [range, setRange] = useState('week')
  const [files, setFiles] = useState<File[]>([])
  const [tags, setTags] = useState(['design', 'sync'])
  const [color, setColor] = useState('#8b5cf6')
  const [desc, setDesc] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  const modalTitle = useRef<HTMLInputElement>(null)

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) { setTitleError(true); modalTitle.current?.focus(); return }
    setBusy(true)
    setTimeout(() => { setBusy(false); setModal(false); useUi.getState().toast({ text: `Created “${title}”` }) }, 900)
  }

  return (
    <Page title="Design system" subtitle="Every component DevFlow is built from, in each of its states. Tokens live in src/ui/tokens.css." wide>
      <nav className="ds-toc" aria-label="On this page">
        {['Foundations', 'Buttons', 'Cards', 'Fields', 'Dropdowns', 'Choices', 'Overlays', 'Scrolling'].map(s => <a key={s} href={`#ds-${s.toLowerCase()}`} onClick={e => { e.preventDefault(); document.getElementById(`ds-${s.toLowerCase()}`)?.scrollIntoView({ behavior: 'smooth' }) }}>{s}</a>)}
      </nav>

      <Section id="ds-foundations" title="Foundations" description="Greys tinted toward violet and differing only in lightness; one accent; the primary action is the inverted colour.">
        <div className="ds-grid ds-swatches">
          <Swatch name="Frame" v="--frame" /><Swatch name="Stage" v="--bg-page" /><Swatch name="Card" v="--bg" /><Swatch name="Raised" v="--bg-raised" />
          <Swatch name="Sunk" v="--bg-sunk" /><Swatch name="Text" v="--text" /><Swatch name="Muted" v="--text-muted" /><Swatch name="Border" v="--border" />
          <Swatch name="Primary" v="--primary" /><Swatch name="Accent" v="--accent" /><Swatch name="Green" v="--green" /><Swatch name="Amber" v="--amber" />
          <Swatch name="Red" v="--red" /><Swatch name="Blue" v="--blue" />
        </div>
        <div className="ds-row ds-type">
          <span style={{ font: 'var(--t-display)' }}>2.4k+</span>
          <span style={{ font: 'var(--t-page)', fontSize: '1.5rem' }}>Page title</span>
          <span style={{ font: 'var(--t-title)' }}>Card title</span>
          <span>Body text, 14px</span>
          <span className="muted" style={{ font: 'var(--t-meta)' }}>Meta, 12px</span>
          <span className="label">Section label</span>
          <code className="mono">mono 12px</code>
        </div>
        <div className="ds-row">
          {(['--shadow-s', '--shadow-m', '--shadow-l', '--inset'] as const).map(s => <div key={s} className="ds-elev" style={{ boxShadow: `var(${s})` }}><code>{s}</code></div>)}
        </div>
      </Section>

      <Section id="ds-buttons" title="Buttons" description="Press: the button sinks and springs back; a ripple spreads from the pointer. One primary per view.">
        <div className="ds-row">
          <Button variant="primary" icon={<Plus size={16} />}>New task</Button>
          <Button variant="accent" icon={<Sparkles size={16} />}>Connect agent</Button>
          <Button icon={<Download size={16} />}>Download CSV</Button>
          <Button variant="ghost" icon={<Copy size={16} />}>Copy link</Button>
          <Button variant="danger" icon={<Trash2 size={16} />}>Delete</Button>
          <Button variant="danger" solid>Delete project</Button>
        </div>
        <div className="ds-row">
          <Button variant="primary" size="s">Small</Button>
          <Button variant="primary">Medium</Button>
          <Button variant="primary" size="l" iconRight={<ArrowRight size={18} />}>Large</Button>
          <Button variant="primary" loading={loading} onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 1600) }}>{loading ? 'Saving…' : 'Save (loading)'}</Button>
          <Button disabled>Disabled</Button>
          <ButtonLink href="#/today" variant="ghost" iconRight={<ArrowRight size={16} />}>A link that looks like a button</ButtonLink>
        </div>
        <div className="ds-row">
          <IconButton label="Settings"><Settings size={18} /></IconButton>
          <IconButton label="Notifications" variant="secondary"><Bell size={18} /></IconButton>
          <IconButton label="More actions" small><MoreHorizontal size={16} /></IconButton>
          <IconButton label="Add" variant="primary"><Plus size={18} /></IconButton>
          <span className="muted">Icon buttons always have a label: it's the tooltip and the accessible name.</span>
        </div>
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

      <Section id="ds-fields" title="Fields" description="Labels above, values at full contrast; fields sit below the surface and lift when focused. Errors say what to do.">
        <div className="ds-grid ds-form">
          <Field label="Task title" required error={titleError ? 'Give the task a title.' : undefined} hint="Short and specific: “Fix login redirect”.">
            <Input ref={nameRef} value={title} placeholder="e.g. Fix login redirect" onChange={e => { setTitle(e.target.value); if (e.target.value) setTitleError(false) }} />
          </Field>
          <Field label="Search"><SearchField value={search} onChange={setSearch} placeholder="Search tasks…" shortcut="/" /></Field>
          <Field label="GitHub token" hint="Stays on this computer."><PasswordField placeholder="github_pat_…" /></Field>
          <Field label="Repository URL" optional><Input type="url" leading={<Github size={15} />} placeholder="https://github.com/you/repo" /></Field>
          <Field label="Estimate" hint="↑ ↓ to step, hold the buttons to repeat."><NumberField value={estimate} onChange={setEstimate} min={0} max={40} step={0.5} unit="h" /></Field>
          <Field label="Due date"><DateField /></Field>
          <Field label="Reminder time"><DateField type="time" /></Field>
          <Field label="Email" error="That doesn't look like an email address."><Input type="email" defaultValue="sami@" leading={<Globe size={15} />} /></Field>
          <Field label="Disabled"><Input value="Read-only value" disabled onChange={() => {}} /></Field>
          <Field label="Tags" hint="Enter or comma adds; Backspace removes the last."><TagInput value={tags} onChange={setTags} suggestions={['design', 'sync', 'agents', 'bug', 'ui']} /></Field>
          <Field label="Description" aside={`${desc.length}/280`} className="ds-span2">
            <TextArea autosize rows={3} maxLength={280} value={desc} onChange={e => setDesc(e.target.value)} placeholder="What needs to happen, and why?" />
          </Field>
          <Field label="Attachments" className="ds-span2"><FileField files={files} onChange={setFiles} multiple accept="image/*,.pdf,.md" /></Field>
          <Field label="Effort"><Slider value={effort} onChange={setEffort} label="Effort" format={v => `${v}%`} minLabel="Quick" maxLabel="Thorough" /></Field>
          <Field label="Project colour"><ColorField value={color} onChange={setColor} swatches={['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#64748b']} /></Field>
        </div>
      </Section>

      <Section id="ds-dropdowns" title="Dropdowns" description="Search appears when the list is long. Keyboard: ↓ ↑ Home End to move, Enter to pick, type to search, Esc to close.">
        <div className="ds-grid ds-form">
          <Field label="Project (searchable)">
            <Dropdown value={project} onChange={setProject} options={PROJECTS.map(p => ({ value: p, label: p, icon: <FolderKanban size={14} /> }))} />
          </Field>
          <Field label="Status (short list)">
            <Dropdown value={status} onChange={setStatus} placeholder="Any status" allowEmpty="Any status"
              options={[{ value: 'Todo', label: 'Todo' }, { value: 'In Progress', label: 'In progress' }, { value: 'In Review', label: 'In review' }, { value: 'Done', label: 'Done' }, { value: 'Cancelled', label: 'Cancelled', disabled: true }]} />
          </Field>
          <Field label="Labels (several)">
            <Dropdown multiple value={labels} onChange={setLabels} placeholder="Add labels"
              options={['bug', 'ui', 'sync', 'agents', 'docs', 'performance', 'security', 'good first issue'].map(l => ({ value: l, label: l }))} />
          </Field>
          <Field label="Assignee (groups and descriptions)">
            <Dropdown value={assignee} onChange={setAssignee} placeholder="Unassigned" allowEmpty="Unassigned" searchable
              options={[
                { value: 'me', label: 'You', description: '@sami', group: 'Suggested' },
                { value: 'ann', label: 'Ann Lee', description: '@ann · admin', group: 'Team' },
                { value: 'bob', label: 'Bob Diaz', description: '@bob · member', group: 'Team' },
                { value: 'cy', label: 'Cy Park', description: '@cy · viewer', group: 'Team', disabled: true },
                { value: 'agent', label: 'AI agent', description: 'Works through MCP', group: 'Agents', keywords: 'claude codex bot' },
              ]} />
          </Field>
        </div>
      </Section>

      <Section id="ds-choices" title="Choices" description="Toggles for on/off, checkboxes for several, radios or a segmented control for one of a few.">
        <div className="ds-grid ds-form">
          <div className="ds-stack">
            <Switch checked={notify} onChange={setNotify} label="Desktop notifications" description="When you're assigned or mentioned.">Desktop notifications</Switch>
            <Checkbox checked={agree} onChange={setAgree} label="Approve destructive agent actions" description="Deletes wait in Activity until you approve them." />
            <Checkbox checked={false} indeterminate onChange={() => {}} label="Some of the subtasks (indeterminate)" />
            <Checkbox checked onChange={() => {}} disabled label="Disabled and checked" />
          </div>
          <CheckboxGroup legend="Show on Today" value={metrics} onChange={setMetrics}
            options={[{ value: 'time', label: 'Time tracked' }, { value: 'bugs', label: 'Open bugs' }, { value: 'agents', label: 'Agent actions' }, { value: 'mentions', label: 'Mentions' }]} />
          <RadioGroup legend="Visibility" value={visibility} onChange={setVisibility}
            options={[{ value: 'private', label: 'Only me', description: 'Stays in this browser.' }, { value: 'team', label: 'Team', description: 'Everyone in the workspace repo.' }, { value: 'public', label: 'Public', description: 'Anyone with the link.', disabled: true }]} />
          <div className="ds-stack">
            <span className="field-label">Range</span>
            <Segmented label="Range" value={range} onChange={setRange} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} />
            <Segmented size="s" label="View" value={plan ?? 'list'} onChange={setPlan} options={[{ value: 'list', label: 'List' }, { value: 'board', label: 'Board' }]} />
          </div>
        </div>
        <RadioGroup legend="New project layout" variant="cards" value={plan} onChange={setPlan}
          options={[
            { value: 'list', label: 'List', description: 'Tasks in rows, grouped by status.', icon: <FolderKanban size={16} /> },
            { value: 'board', label: 'Board', description: 'Columns you drag cards between.', icon: <Calendar size={16} /> },
            { value: 'bugs', label: 'Bug tracker', description: 'Severity first, then age.', icon: <Bug size={16} /> },
          ]} />
      </Section>

      <Section id="ds-overlays" title="Overlays" description="Modals trap focus and return it; tooltips show on hover after a pause and on keyboard focus; menus and dropdowns flip to fit.">
        <div className="ds-row">
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => { setTitle(''); setTitleError(false); setModal(true) }}>Open a form modal</Button>
          <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => setConfirm(true)}>Open a confirmation</Button>
          <Tooltip content="Tooltips also describe things that aren't icon buttons."><Button variant="ghost">Hover or focus me</Button></Tooltip>
          <Tooltip content="Search everything" shortcut="⌘K" side="bottom"><Button variant="ghost">With a shortcut</Button></Tooltip>
          <Menu label="Sort by" onPick={() => {}}
            items={[{ value: 'due', label: 'Due date', checked: true, hint: 'D' }, { value: 'pri', label: 'Priority', checked: false, hint: 'P' }, { value: 'new', label: 'Newest', checked: false }]}
            trigger={p => <Button {...p} iconRight={<MoreHorizontal size={16} />}>Menu</Button>} />
          <span className="muted">Pills:</span>
          <Pill tone="green">Done</Pill><Pill tone="amber">Due in 3 days</Pill><Pill tone="red">Overdue</Pill><Pill tone="accent">AI</Pill><Pill outline>Draft</Pill>
          <span className="muted">Keys: <Kbd>⌘</Kbd> <Kbd>K</Kbd></span>
        </div>
      </Section>

      <Section id="ds-scrolling" title="Scrolling" description="Glass overlay scrollbars that take no space, and shades at any edge with more content behind it.">
        <div className="ds-grid ds-cards">
          <Card padding="none" className="ds-scroll-card">
            <CardHeader title="Recent activity" description="Scroll: the shades follow." />
            <ScrollArea className="ds-scroll" innerClassName="ds-scroll-inner">
              {Array.from({ length: 24 }, (_, i) => <div key={i} className="row"><span className="row-main"><span className="row-title">Agent created task DF-{(1200 + i * 7).toString(36).toUpperCase()}</span></span><span className="row-meta">{i + 1}m ago</span></div>)}
            </ScrollArea>
          </Card>
          <Card padding="none" className="ds-scroll-card">
            <CardHeader title="Sideways" description="Horizontal scrolling gets shades too." />
            <ScrollArea axis="x" className="ds-scroll-x" innerClassName="ds-scroll-x-inner">
              {Array.from({ length: 12 }, (_, i) => <Card key={i} variant={i === 0 ? 'feature' : 'default'} padding="s" className="ds-mini"><strong>Sprint {i + 1}</strong><span className="muted">{8 + i} tasks</span></Card>)}
            </ScrollArea>
          </Card>
        </div>
      </Section>

      <Modal open={modal} onClose={() => setModal(false)} title="New task" description="It goes to the Inbox unless you pick a project." onSubmit={save}
        footer={<><Button variant="ghost" onClick={() => setModal(false)}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create task</Button></>}>
        <Field label="Title" required error={titleError ? 'Give the task a title.' : undefined}>
          <Input ref={modalTitle} value={title} onChange={e => { setTitle(e.target.value); if (e.target.value) setTitleError(false) }} placeholder="e.g. Review PR #88" autoFocus />
        </Field>
        <div className="modal-grid">
          <Field label="Project"><Dropdown value={project} onChange={setProject} options={PROJECTS} /></Field>
          <Field label="Due"><DateField /></Field>
        </div>
        <div className="field"><span className="field-label" aria-hidden="true">Who can see it</span><Segmented label="Who can see it" value={visibility ?? 'team'} onChange={setVisibility} options={[{ value: 'private', label: 'Only me', icon: <Lock size={14} /> }, { value: 'team', label: 'Team', icon: <Users size={14} /> }]} /></div>
        <Field label="Notes" optional><TextArea autosize rows={3} placeholder="Anything the assignee should know" /></Field>
      </Modal>
      <ConfirmModal open={confirm} onClose={() => setConfirm(false)} title="Delete “Billing service”?"
        description="Its 14 tasks go to Trash with it. You can restore them for 30 days." confirmLabel="Delete project"
        onConfirm={() => { setConfirm(false); useUi.getState().toast({ text: 'Deleted “Billing service”' }) }} />
    </Page>
  )
}
