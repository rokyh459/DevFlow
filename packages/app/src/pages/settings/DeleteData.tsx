import { Trash2 } from 'lucide-react'
import { backend } from '@devflow/backend'
import { emptyWorkspace, newWorkspaceId } from '@devflow/core/workspace/registry'
import { onPhone } from '@devflow/kit/routing/surface'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '@devflow/kit/workspace/workspace'
import { Button } from '@devflow/ui'
import { SetRow } from '@devflow/ui/SettingRows'
import { askWhere } from './askWhere'

/** Settings → Storage: start again with nothing, once that is confirmed. */
export function DeleteData() {
  const ws = useCurrentWorkspace(), more = (useWorkspaces()?.length ?? 1) > 1
  if (!ws) return null
  const all = 'Every project, task, note, doc, routine and expense'
  const ask = () => askWhere({
    title: more ? `Delete all data in ${ws.name}?` : 'Delete all data?', submitLabel: 'Delete all data',
    description: `${all} goes, and the settings with them. There is no undo. Google files stay.`,
    here: `${all} leaves this ${onPhone() ? 'phone' : 'computer'}, and the settings with them. There is no undo. A GitHub backup and Google files stay.`,
    remove: async everywhere => {
      const next = newWorkspaceId()
      if (everywhere) await backend.deleteEverywhere!(next)
      await openWorkspace((await emptyWorkspace(ws.id, next)).id)
    },
  })
  return (
    <SetRow id="delete-data" icon={<Trash2 size={16} />} title="Delete all data" hint={more ? `Everything in ${ws.name}` : undefined}>
      <Button size="s" variant="danger" onClick={() => void ask()}>Delete…</Button>
    </SetRow>
  )
}
