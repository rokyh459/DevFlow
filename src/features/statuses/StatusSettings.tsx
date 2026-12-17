import React from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { BUILT_IN, type StatusOf } from '../../core/model/status'
import type { Status } from '../../core/model/schemas'
import { act } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { Button, IconButton, Menu } from '../../ui'
import { StatusIcon, statusForm, useStatuses } from './status'
import { SetGroup, SetRow } from '../settings/parts'

/** Settings → Statuses: the person's own, each under the built-in one it works like. */
export function StatusSettings() {
  return <>{(['task', 'project'] as const).map(of => <Group key={of} of={of} />)}</>
}

function Group({ of }: { of: StatusOf }) {
  const mine = useStatuses().filter(s => s.for === of)
  return (
    <SetGroup title={of === 'task' ? 'Tasks' : 'Projects'} actions={<Button size="s" variant="ghost" icon={<Plus size={13} />} aria-label={`Add a ${of} status`} onClick={() => statusForm(of)}>Add</Button>}>
      {BUILT_IN[of].map(base => <React.Fragment key={base}>
        <SetRow className="status-row" icon={<StatusIcon base={base} />} title={base} />
        {mine.filter(s => s.base === base).map(s => <Own key={s.id} status={s} />)}
      </React.Fragment>)}
    </SetGroup>
  )
}

function Own({ status: s }: { status: Status }) {
  const pick = (v: string) => v === 'edit' ? statusForm(s.for, { edit: s })
    : confirmAction(`Remove “${s.title}”?`, `What has it goes back to ${s.base}. You can restore the status from Trash.`, 'Remove', () => act('status.delete', { id: s.id }))
  return (
    <SetRow icon={<StatusIcon base={s.base} color={s.color} />} title={s.title} hint={`Works like ${s.base}`} className="status-row own">
      <Menu label={`Actions for “${s.title}”`} placement="bottom-end" onPick={pick} items={[
        { value: 'edit', label: 'Change name or colour…', icon: <Pencil size={14} /> }, 'divider',
        { value: 'remove', label: 'Remove…', icon: <Trash2 size={14} />, danger: true },
      ]} trigger={p => <IconButton small label={`Actions for “${s.title}”`} {...p}><MoreHorizontal size={16} /></IconButton>} />
    </SetRow>
  )
}
