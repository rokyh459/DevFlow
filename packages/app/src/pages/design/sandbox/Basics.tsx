import { useState } from 'react'
import { Section } from './parts'
import { PageHeaderVariants } from '../PageHeaders'
import { Button, ButtonLink, IconButton, Tooltip, Menu, Pill, Kbd, Avatar, AiBadge, TaskCheck } from '@devflow/ui'
import { Plus, Sparkles, Download, Copy, Trash2, ArrowRight, Settings, Bell, MoreHorizontal, Archive, Pencil, Star, Inbox } from 'lucide-react'

const Swatch = ({ name, v }: { name: string; v: string }) => (
  <div className="ds-swatch"><span style={{ background: `var(${v})` }} /><strong>{name}</strong><code>{v}</code></div>
)

/** Colours, type, headers, buttons, tooltips, menus and badges. */
export function Basics() {
  const [loading, setLoading] = useState(false)
  const [checks, setChecks] = useState<Record<string, string>>({ a: 'Todo', b: 'In Progress', c: 'In Review', d: 'Done', e: 'Cancelled' })

  return (
    <>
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

      <Section id="ds-page-headers" title="Page headers" description="Every page opens with one, so it carries the app's character. Five candidates, each with real content; pick one (by letter) and it becomes the header of every page.">
        <PageHeaderVariants />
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

      <Section id="ds-tooltips" title="Tooltips" description="A dark chip in both themes, 6px from its trigger, no arrow. Hover pauses first; keyboard focus shows at once; Esc hides. Long text wraps.">
        <div className="ds-row">
          <Tooltip content="Top (default)"><Button variant="ghost">Top</Button></Tooltip>
          <Tooltip content="Right" side="right"><Button variant="ghost">Right</Button></Tooltip>
          <Tooltip content="Bottom" side="bottom"><Button variant="ghost">Bottom</Button></Tooltip>
          <Tooltip content="Left" side="left"><Button variant="ghost">Left</Button></Tooltip>
          <Tooltip content="Search everything" shortcut="⌘K"><Button variant="ghost">With a shortcut</Button></Tooltip>
          <Tooltip content="Connect a GitHub repo to back up and share this workspace with your team."><Button variant="ghost">Long text wraps</Button></Tooltip>
          <IconButton label="Archive"><Archive size={18} /></IconButton>
          <span className="muted">An icon button's label is its tooltip.</span>
        </div>
      </Section>

      <Section id="ds-menus" title="Menus" description="Actions on a thing. Icons on the left, shortcuts on the right, destructive last after a divider. Right-click opens the same menu where it makes sense (sidebar pages).">
        <div className="ds-row">
          <Menu label="Task actions" onPick={() => {}}
            items={[
              { value: 'edit', label: 'Rename', icon: <Pencil size={14} />, hint: 'R' },
              { value: 'star', label: 'Add to Today', icon: <Star size={14} />, hint: 'T' },
              { value: 'inbox', label: 'Move to Inbox', icon: <Inbox size={14} />, disabled: true },
              'divider',
              { value: 'del', label: 'Delete', icon: <Trash2 size={14} />, danger: true },
            ]}
            trigger={p => <Button {...p} iconRight={<MoreHorizontal size={16} />}>Actions</Button>} />
          <Menu label="Sort by" onPick={() => {}}
            items={[{ value: 'due', label: 'Due date', checked: true, hint: 'D' }, { value: 'pri', label: 'Priority', checked: false, hint: 'P' }, { value: 'new', label: 'Newest', checked: false }]}
            trigger={p => <Button {...p} variant="ghost">Sort: Due date</Button>} />
          <Menu label="More" onPick={() => {}} items={[{ value: 'copy', label: 'Copy link', icon: <Copy size={14} /> }, { value: 'archive', label: 'Archive', icon: <Archive size={14} /> }]}
            trigger={p => <IconButton small label="More" {...p}><MoreHorizontal size={16} /></IconButton>} />
        </div>
      </Section>

      <Section id="ds-badges" title="Badges" description="Small status: pills for state, keys for shortcuts, avatars for people, the AI badge for agent work, the task check for progress.">
        <div className="ds-row">
          <Pill>Default</Pill><Pill tone="green">Done</Pill><Pill tone="amber">Due in 3 days</Pill><Pill tone="red">Overdue</Pill>
          <Pill tone="blue">In review</Pill><Pill tone="violet">Design</Pill><Pill tone="accent">New</Pill><Pill outline>Draft</Pill>
        </div>
        <div className="ds-row">
          <span className="muted">Keys:</span> <Kbd>⌘</Kbd><Kbd>K</Kbd><Kbd>Esc</Kbd><Kbd>[</Kbd>
          <span className="muted">People:</span> <Avatar login={null} /><Avatar login="octocat" /><Avatar login="octocat" size="l" />
          <span className="muted">Agent:</span> <AiBadge />
        </div>
        <div className="ds-row">
          {Object.entries(checks).map(([k, st]) => (
            <span key={k} className="ds-check"><TaskCheck status={st} title={st} onToggle={() => setChecks(c => ({ ...c, [k]: st === 'Done' ? 'Todo' : 'Done' }))} /><span className="muted">{st}</span></span>
          ))}
        </div>
      </Section>
    </>
  )
}
