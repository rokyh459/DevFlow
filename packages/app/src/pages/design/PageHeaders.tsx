import React, { useState } from 'react'
import { Bug, ChevronRight, Filter, FolderKanban, Inbox, Info, Plus, Search, type LucideIcon } from 'lucide-react'
import { Button, IconButton, Segmented, Tooltip } from '@devflow/ui'

/**
 * Page header candidates. Every page has a header, so it's the most repeated piece of the app: these are the
 * options to choose from, each shown with real content from three pages. The chosen one becomes <Page>'s header.
 */

interface Example {
  icon: LucideIcon
  group: string
  title: string
  subtitle: string
  count: number
  stats: { value: string; label: string; tone?: 'red' | 'amber' }[]
  tabs: { label: string; count?: number }[]
  primary: { label: string; icon: React.ReactNode }
}

const EXAMPLES: Record<string, Example> = {
  inbox: {
    icon: Inbox, group: 'Home', title: 'Inbox', count: 7,
    subtitle: 'Captured from pages you visit (right-click → Add to DevFlow) or quick add. Sort each into Today or a project.',
    stats: [{ value: '7', label: 'to sort' }, { value: '3', label: 'today' }, { value: '4d', label: 'oldest', tone: 'amber' }],
    tabs: [{ label: 'All', count: 7 }, { label: 'From pages', count: 4 }, { label: 'Quick add', count: 3 }],
    primary: { label: 'Capture', icon: <Plus size={16} /> },
  },
  bugs: {
    icon: Bug, group: 'Plan', title: 'Bugs', count: 8,
    subtitle: 'Every open bug across projects, worst first.',
    stats: [{ value: '8', label: 'open' }, { value: '2', label: 'critical', tone: 'red' }, { value: '12d', label: 'oldest' }],
    tabs: [{ label: 'Open', count: 8 }, { label: 'Critical', count: 2 }, { label: 'Fixed' }],
    primary: { label: 'Report bug', icon: <Plus size={16} /> },
  },
  projects: {
    icon: FolderKanban, group: 'Plan', title: 'Projects', count: 4,
    subtitle: 'Everything you’re building, with its tasks, board, bugs and docs.',
    stats: [{ value: '3', label: 'active' }, { value: '27', label: 'open tasks' }, { value: '1', label: 'due this week', tone: 'amber' }],
    tabs: [{ label: 'Active', count: 3 }, { label: 'Planning', count: 1 }, { label: 'Archived' }],
    primary: { label: 'New project', icon: <Plus size={16} /> },
  },
}

const Actions = ({ ex }: { ex: Example }) => (
  <div className="ph-actions">
    <IconButton label="Search this page"><Search size={16} /></IconButton>
    <Button variant="ghost" icon={<Filter size={15} />}>Filter</Button>
    <Button variant="primary" icon={ex.primary.icon}>{ex.primary.label}</Button>
  </div>
)

/** A: the page's own sidebar icon on a soft tile, so the header and the nav item read as one thing. */
function IconTile({ ex }: { ex: Example }) {
  const Icon = ex.icon
  return (
    <header className="ph ph-tile">
      <span className="ph-tile-icon"><Icon size={20} strokeWidth={1.8} /></span>
      <div className="ph-titles">
        <h1>{ex.title}</h1>
        <p>{ex.subtitle}</p>
      </div>
      <Actions ex={ex} />
    </header>
  )
}

/** B: where you are (the sidebar group) above the title, the count beside it, a hairline under everything. */
function Eyebrow({ ex }: { ex: Example }) {
  return (
    <header className="ph ph-eyebrow">
      <div className="ph-titles">
        <span className="ph-kicker">{ex.group}</span>
        <h1>{ex.title}<span className="ph-count">{ex.count}</span></h1>
        <p>{ex.subtitle}</p>
      </div>
      <Actions ex={ex} />
    </header>
  )
}

/** Compact actions: icon buttons for the secondary ones, one small primary. */
const SlimActions = ({ ex }: { ex: Example }) => (
  <div className="ph-actions">
    <IconButton small label="Search this page"><Search size={15} /></IconButton>
    <IconButton small label="Filter"><Filter size={15} /></IconButton>
    <Button variant="primary" size="s" icon={ex.primary.icon}>{ex.primary.label}</Button>
  </div>
)
/** The description, kept for whoever wants it, behind an ⓘ (hover or focus). */
const About = ({ ex }: { ex: Example }) => (
  <Tooltip content={ex.subtitle} side="bottom">
    <button type="button" className="ph-about" aria-label={`About ${ex.title}`}><Info size={14} /></button>
  </Tooltip>
)

/** C1: one slim line. Icon, title, count, ⓘ for the description; compact actions. */
function Slim({ ex }: { ex: Example }) {
  const Icon = ex.icon
  return (
    <header className="ph ph-slim">
      <Icon size={17} strokeWidth={1.8} className="ph-slim-icon" />
      <h1>{ex.title}</h1>
      <span className="ph-num">{ex.count}</span>
      <About ex={ex} />
      <span className="ph-spacer" />
      <SlimActions ex={ex} />
    </header>
  )
}

/** C2: the same line, with the page's views as a small switch right after the title (no separate tab row). */
function SlimViews({ ex }: { ex: Example }) {
  const Icon = ex.icon
  const [view, setView] = useState(ex.tabs[0].label)
  return (
    <header className="ph ph-slim">
      <Icon size={17} strokeWidth={1.8} className="ph-slim-icon" />
      <h1>{ex.title}</h1>
      <span className="ph-sep" aria-hidden="true" />
      <Segmented size="s" label={`${ex.title} view`} value={view} onChange={setView}
        options={ex.tabs.map(t => ({ value: t.label, label: t.count !== undefined ? `${t.label} ${t.count}` : t.label }))} />
      <span className="ph-spacer" />
      <SlimActions ex={ex} />
    </header>
  )
}

/** C3: a path instead of an icon (group › page), for pages that live deep (a project's board, a note). */
function SlimPath({ ex }: { ex: Example }) {
  return (
    <header className="ph ph-slim">
      <nav className="ph-path" aria-label="Breadcrumbs"><a href="#">{ex.group}</a><ChevronRight size={14} /></nav>
      <h1>{ex.title}</h1>
      <span className="ph-num">{ex.count}</span>
      <About ex={ex} />
      <span className="ph-spacer" />
      <SlimActions ex={ex} />
    </header>
  )
}

/** D: the numbers that matter on this page take the right side, so the header says something, not just a name. */
function Stats({ ex }: { ex: Example }) {
  return (
    <header className="ph ph-stats">
      <div className="ph-titles">
        <h1>{ex.title}</h1>
        <p>{ex.subtitle}</p>
        <div className="ph-actions-left"><Button variant="primary" size="s" icon={ex.primary.icon}>{ex.primary.label}</Button><Button variant="ghost" size="s" icon={<Filter size={14} />}>Filter</Button></div>
      </div>
      <dl className="ph-figures">
        {ex.stats.map(s => <div key={s.label} data-tone={s.tone}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
      </dl>
    </header>
  )
}

/** E: title and actions on top, the page's views as tabs with counts along a line underneath. */
function Tabs({ ex }: { ex: Example }) {
  const [tab, setTab] = useState(0)
  return (
    <header className="ph ph-tabs">
      <div className="ph-tabs-top">
        <div className="ph-titles"><h1>{ex.title}</h1><p>{ex.subtitle}</p></div>
        <Actions ex={ex} />
      </div>
      <nav className="ph-tabbar" aria-label={`${ex.title} views`}>
        {ex.tabs.map((t, i) => (
          <button key={t.label} type="button" aria-current={tab === i || undefined} onClick={() => setTab(i)}>
            {t.label}{t.count !== undefined && <span>{t.count}</span>}
          </button>
        ))}
      </nav>
    </header>
  )
}

const VARIANTS = [
  { id: 'A', name: 'Icon tile', note: 'The page’s sidebar icon on a soft tile. Ties the header to the nav; calm and recognisable.', C: IconTile },
  { id: 'B', name: 'Eyebrow', note: 'The sidebar group above the title, the count beside it, a hairline under. Editorial, tells you where you are.', C: Eyebrow },
  { id: 'C1', name: 'Slim', note: 'One 36px line: icon, title, count. The description sits behind ⓘ; secondary actions are icons.', C: Slim },
  { id: 'C2', name: 'Slim + views', note: 'C1 with the page’s views as a small switch beside the title, so filters cost no extra row.', C: SlimViews },
  { id: 'C3', name: 'Slim + path', note: 'C1 with “group ›” before the title instead of the icon. Suits nested pages (a project, a note).', C: SlimPath },
  { id: 'D', name: 'Stats', note: 'Key numbers instead of a bare title. The most informative; best on overview pages.', C: Stats },
  { id: 'E', name: 'Tabs', note: 'The page’s views as tabs with counts under the title. Filters become part of the header.', C: Tabs },
]

export function PageHeaderVariants() {
  const [page, setPage] = useState('inbox')
  const ex = EXAMPLES[page]
  return (
    <div className="ph-variants">
      <Segmented size="s" label="Example page" value={page} onChange={setPage}
        options={[{ value: 'inbox', label: 'Inbox' }, { value: 'bugs', label: 'Bugs' }, { value: 'projects', label: 'Projects' }]} />
      {VARIANTS.map(({ id, name, note, C }) => (
        <figure key={id} className="ph-frame">
          <figcaption><span className="ph-id">{id}</span><strong>{name}</strong><span className="muted">{note}</span></figcaption>
          <div className="ph-stage"><C key={page} ex={ex} /><div className="ph-content" aria-hidden="true"><span /><span /><span /></div></div>
        </figure>
      ))}
    </div>
  )
}
