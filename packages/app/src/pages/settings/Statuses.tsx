import { isOn } from '@devflow/core/modules/flags'
import React from 'react'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { BUILT_IN, type StatusOf } from '@devflow/core/model/status'
import type { Status } from '@devflow/core/model/schemas'
import { act } from '@devflow/kit/data/hooks'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { Button, IconButton, Menu } from '@devflow/ui'
import { StatusIcon, statusForm, useStatuses } from '@devflow/kit/layout/status'
import { SetGroup, SetRow } from '@devflow/ui/SettingRows'

/** Settings → General: the person's own statuses, each under the built-in one it works like. */
export function StatusSettings() {
  const kinds = (['task', 'project'] as const).filter(of => isOn(of === 'task' ? 'tasks' : 'projects'))
  return <>{kinds.map((of, i) => <Group key={of} id={i ? undefined : 'statuses'} of={of} />)}</>
}

function Group({ of, id }: { of: StatusOf; id?: string }) {
  const mine = useStatuses().filter(s => s.for === of)
  return (
    <SetGroup id={id} title={of === 'task' ? 'Task statuses' : 'Project statuses'} actions={<Button size="s" variant="ghost" icon={<Plus size={13} />} aria-label={`Add a ${of} status`} onClick={() => statusForm(of)}>Add</Button>}>
      {BUILT_IN[of].map(base => <React.Fragment key={base}>
        <SetRow className="status-row" icon={<StatusIcon base={base} />} title={base} />
        {mine.filter(s => s.base === base).map(s => <Own key={s.id} status={s} />)}
      </React.Fragment>)}
    </SetGroup>
  )
}

function Own({ status: s }: { status: Status }) {
  const pick = (v: string) => v === 'edit' ? statusForm(s.for, { edit: s })
    : confirmAction(`Remove “${s.title}”?`, `Items with it go back to ${s.base}.`, 'Remove', () => act('status.delete', { id: s.id }))
  return (
    <SetRow icon={<StatusIcon base={s.base} color={s.color} />} title={s.title} hint={`Works like ${s.base}`} className="status-row own">
      <Menu label={`Actions for “${s.title}”`} placement="bottom-end" onPick={pick} items={[
        { value: 'edit', label: 'Change name or colour…', icon: <Pencil size={14} /> }, 'divider',
        { value: 'remove', label: 'Remove…', icon: <Trash2 size={14} />, danger: true },
      ]} trigger={p => <IconButton small label={`Actions for “${s.title}”`} {...p}><MoreHorizontal size={16} /></IconButton>} />
    </SetRow>
  )
}
