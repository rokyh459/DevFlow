import { Trash2 } from 'lucide-react'
import { emptyWorkspace } from '@devflow/core/workspace/registry'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { onPhone } from '@devflow/kit/routing/surface'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '@devflow/kit/workspace/workspace'
import { Button } from '@devflow/ui'
import { SetRow } from '@devflow/ui/SettingRows'

/** Settings → Storage: start again with nothing, once that is confirmed. */
export function DeleteData() {
  const ws = useCurrentWorkspace(), more = (useWorkspaces()?.length ?? 1) > 1
  if (!ws) return null
  const ask = () => confirmAction(more ? `Delete all data in ${ws.name}?` : 'Delete all data?',
    `Every project, task, note, doc and routine leaves this ${onPhone() ? 'phone' : 'computer'}, and the settings with them. There is no undo. A GitHub backup and Google files stay.`,
    'Delete all data', async () => { await openWorkspace((await emptyWorkspace(ws.id)).id) })
  return (
    <SetRow id="delete-data" icon={<Trash2 size={16} />} title="Delete all data" hint={more ? `Everything in ${ws.name}` : undefined}>
      <Button size="s" variant="danger" onClick={ask}>Delete…</Button>
    </SetRow>
  )
}
