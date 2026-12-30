import { useState, useRef } from 'react'
import { Section, PROJECTS } from './parts'
import { Field, Input, SearchField, PasswordField, NumberField, DateField, TimeField, TagInput, TextArea, FileField, Slider, ColorField, Dropdown, Switch, Checkbox, CheckboxGroup, RadioGroup, Segmented } from '@devflow/ui'
import { Github, Globe, FolderKanban, Calendar, Bug } from 'lucide-react'

/** Fields, dropdowns and choices. */
export function Inputs() {
  const [project, setProject] = useState<string | null>('DevFlow v2')
  const [status, setStatus] = useState<string | null>(null)
  const [labels, setLabels] = useState<string[]>(['bug', 'ui'])
  const [assignee, setAssignee] = useState<string | null>(null)
  const [search, setSearch] = useState('')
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
  const [date, setDate] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>('14:30')
  const [desc, setDesc] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)

  return (
    <>
      <Section id="ds-fields" title="Fields" description="An outlined box with its label in it. The label moves into the border when the field is active or filled. Errors say what to do.">
        <div className="ds-grid ds-form">
          <Field label="Task title" required hint="Short and specific: “Fix login redirect”.">
            <Input ref={nameRef} placeholder="e.g. Fix login redirect" />
          </Field>
          <Field label="Search"><SearchField value={search} onChange={setSearch} placeholder="Search tasks…" shortcut="/" /></Field>
          <Field label="GitHub token" hint="Stays on this computer."><PasswordField placeholder="github_pat_…" /></Field>
          <Field label="Repository URL" optional><Input type="url" leading={<Github size={15} />} placeholder="https://github.com/you/repo" /></Field>
          <Field label="Estimate" hint="↑ ↓ to step, hold the buttons to repeat."><NumberField value={estimate} onChange={setEstimate} min={0} max={40} step={0.5} unit="h" /></Field>
          <Field label="Due date"><DateField value={date} onChange={setDate} /></Field>
          <Field label="Time"><TimeField size="m" value={time} onChange={setTime} /></Field>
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
    </>
  )
}
