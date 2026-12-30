import { ChevronDown, Code2, FileText, FolderKanban, ListTodo, Plus, StickyNote } from 'lucide-react'
import { useMedia } from '@devflow/kit/data/hooks'
import { keysNow, useBindings } from '@devflow/kit/shortcuts/shortcuts'
import { Button, Menu, Tooltip } from '@devflow/ui'
import { shows } from '@devflow/core/modules/flags'
import { moduleCommands } from '@devflow/kit/registry/registry'
import { newProject } from '@devflow/kit/forms/create'

/** Everything that can be made from Home: side by side, or behind one button where there is no room. */
export function CreateButtons() {
  const narrow = useMedia('(max-width: 70rem)')
  const kinds = [
    { value: 'task', label: 'Task', icon: <ListTodo size={14} />, run: () => void moduleCommands['new.task']() },
    { value: 'note', label: 'Note', icon: <StickyNote size={14} />, run: () => void moduleCommands['new.note']() },
    { value: 'doc', label: 'Doc', icon: <FileText size={14} />, run: () => void moduleCommands['new.doc']() },
    { value: 'snippet', label: 'Snippet', icon: <Code2 size={14} />, run: () => void moduleCommands['new.snippet']() },
    { value: 'project', label: 'Project', icon: <FolderKanban size={14} />, run: () => newProject() },
  ].filter(k => shows('commands', `new.${k.value}`))
  useBindings(s => s.bindings)
  if (!kinds.length) return null
  const main = kinds.find(k => k.value === 'task')
  return (
    <>
      {narrow ? (
        <Menu label="Create" placement="bottom-end" items={kinds.map(({ value, label, icon }) => ({ value, icon, hint: keysNow(`new.${value}`), label: `New ${label.toLowerCase()}` }))} onPick={v => kinds.find(k => k.value === v)!.run()}
          trigger={p => <Button variant="primary" icon={<Plus size={14} />} iconRight={<ChevronDown size={13} />} {...p}>New</Button>} />
      ) : <>
        {kinds.filter(k => k !== main).map(k => <Tooltip key={k.value} content={`New ${k.value}`} shortcut={keysNow(`new.${k.value}`)} labelOnly side="bottom"><Button icon={<Plus size={14} />} aria-label={`New ${k.value}`} onClick={k.run}>{k.label}</Button></Tooltip>)}
        {main && <Tooltip content="New task" shortcut={keysNow('new.task')} labelOnly side="bottom"><Button variant="primary" icon={<Plus size={14} />} onClick={main.run}>New task</Button></Tooltip>}
      </>}
    </>
  )
}
