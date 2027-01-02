import React from 'react'
import { TriangleAlert } from 'lucide-react'
import { backend } from '@devflow/backend'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { onPhone } from '@devflow/kit/routing/surface'

/**
 * Asks before a workspace or all in it is deleted, and from which devices when others can be told. Nothing is deleted
 * here when they can't be reached. `here`: what is said when this device is all there is to choose.
 */
export async function askWhere({ title, submitLabel, description, here, remove }: {
  title: string; submitLabel: string; description: string; here: string; remove: (everywhere: boolean) => Promise<void>
}) {
  const others = !!backend.deleteEverywhere && !!(await backend.status())
  openForm({
    title, submitLabel, danger: true, icon: <TriangleAlert size={16} />, description: others ? description : here,
    fields: others ? [{
      key: 'from', type: 'choice', label: 'Delete from', initial: 'here',
      options: [
        { value: 'here', label: onPhone() ? 'This phone' : 'This computer', description: 'Your other devices and the GitHub backup keep it. Changes not backed up yet are lost.' },
        { value: 'all', label: 'All my devices', description: 'The others at their next backup, once their DevFlow is up to date. The backup repo keeps its history.' },
      ],
    }] : [],
    onSubmit: values => remove(values.from === 'all'),
  })
}
