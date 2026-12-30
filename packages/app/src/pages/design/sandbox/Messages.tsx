import { openForm, confirmAction } from '@devflow/kit/forms/FormDialog'
import { ListTodo, Plus, Trash2 } from 'lucide-react'
import { PROJECTS, Section } from './parts'
import { useUi } from '@devflow/kit/data/state'
import { Button, Card, EmptyState, CardHeader, ScrollArea } from '@devflow/ui'
import { ART_NAMES, Art } from '@devflow/ui/Art'
import { Markdown } from '@devflow/ui/Markdown'

const MARKDOWN = `## Sync design

Three-way merge **per field**, with the base kept locally. See [the PR](https://github.com).

- Edits to different fields merge
- The same field on both sides goes to *Conflicts*

\`\`\`ts
await devflow.call('task.create', { title: 'Ship it' })
\`\`\`

> Repo files that don't match the schema are refused.`

const openExample = () => openForm({
  title: 'New task', description: 'It goes to the Inbox unless you pick a project.', submitLabel: 'Create task', icon: <ListTodo size={16} />,
  fields: [
    { key: 'title', label: 'Title', required: true, placeholder: 'e.g. Review PR #88' },
    { key: 'project', label: 'Project', type: 'select', half: true, initial: PROJECTS[0], options: PROJECTS },
    { key: 'due', label: 'Due', type: 'date', half: true },
    { key: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Anything the assignee should know' },
  ],
  onSubmit: v => { useUi.getState().toast({ text: `Created “${v.title}”` }) },
})

/** Feedback, text, windows and scrolling. */
export function Messages() {
  return (
    <>
      <Section id="ds-feedback" title="Feedback" description="Toasts confirm what just happened (with Undo when it can be undone); errors say what to do. Empty states explain and offer the next step.">
        <div className="ds-row">
          <Button onClick={() => useUi.getState().toast({ text: 'Moved “Ship it” to Done' })}>Show a toast</Button>
          <Button variant="danger" onClick={() => useUi.getState().toast({ text: 'Sync failed: the token has expired. Add a new one in Settings.', tone: 'error' })}>Show an error toast</Button>
          <Button variant="primary" loading>Saving…</Button>
        </div>
        <div className="ds-grid ds-cards">
          <Card><EmptyState art="clear" title="Inbox zero" actions={<Button size="s" icon={<Plus size={14} />}>Capture a task</Button>}>
            Things you capture from the popup or the command bar land here until you sort them.
          </EmptyState></Card>
          <Card><EmptyState art="search" title="No bugs match">Try a different severity, or clear the filters.</EmptyState></Card>
        </div>
        <div className="ds-arts">{ART_NAMES.map(n => <figure key={n}><Art name={n} /><figcaption>{n}</figcaption></figure>)}</div>
      </Section>

      <Section id="ds-content" title="Content" description="Notes, docs and descriptions render Markdown: headings, lists, links, code and quotes.">
        <Card><Markdown source={MARKDOWN} /></Card>
      </Section>

      <Section id="ds-windows-and-questions" title="Windows and questions" description="Forms open in windows: several at once, moved, resized, put at the side or minimized into the dock. A question is a small window too; it names the thing and says what happens to it.">
        <div className="ds-row">
          <Button variant="primary" icon={<Plus size={16} />} onClick={openExample}>Open a window</Button>
          <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => confirmAction('Delete “Billing service”?', 'Its 14 tasks go to Trash with it. You can restore them for 30 days.', 'Delete project', () => useUi.getState().toast({ text: 'Deleted “Billing service”' }))}>Open a confirmation</Button>
        </div>
      </Section>

      <Section id="ds-scrolling" title="Scrolling" description="Glass overlay scrollbars that take no space. Any edge with more content behind it fades into the surface's own colour.">
        <div className="ds-grid ds-cards">
          <Card padding="none" className="ds-scroll-card">
            <CardHeader title="Recent activity" description="Scroll: the fades follow." />
            <ScrollArea className="ds-scroll" innerClassName="ds-scroll-inner">
              {Array.from({ length: 24 }, (_, i) => <div key={i} className="row"><span className="row-main"><span className="row-title">Agent created task DF-{(1200 + i * 7).toString(36).toUpperCase()}</span></span><span className="row-meta">{i + 1}m ago</span></div>)}
            </ScrollArea>
          </Card>
          <Card padding="none" className="ds-scroll-card">
            <CardHeader title="Sideways" description="Horizontal scrolling fades too." />
            <ScrollArea axis="x" className="ds-scroll-x" innerClassName="ds-scroll-x-inner">
              {Array.from({ length: 12 }, (_, i) => <Card key={i} variant={i === 0 ? 'feature' : 'default'} padding="s" className="ds-mini"><strong>Sprint {i + 1}</strong><span className="muted">{8 + i} tasks</span></Card>)}
            </ScrollArea>
          </Card>
        </div>
      </Section>
    </>
  )
}
