import { Trash2 } from 'lucide-react'
import { emptyWorkspace } from '../../core/workspace/registry'
import { confirmAction } from '../../app/FormDialog'
import { onPhone } from '../../app/surface'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '../../app/workspace'
import { Button } from '../../ui'
import { SetRow } from './parts'

/** Settings → Storage: start again with nothing, once that is confirmed. */
export function DeleteData() {
  const ws = useCurrentWorkspace(), more = (useWorkspaces()?.length ?? 1) > 1
  if (!ws) return null
  const ask = () => confirmAction(more ? `Delete all data in ${ws.name}?` : 'Delete all data?',
    `Every project, task, note, doc and routine leaves this ${onPhone() ? 'phone' : 'computer'}, and the settings with them. There is no undo. A GitHub backup and Google files stay.`,
    'Delete all data', async () => { await openWorkspace((await emptyWorkspace(ws.id)).id) })
  return (
    <SetRow icon={<Trash2 size={16} />} title="Delete all data" hint={more ? `Everything in ${ws.name}` : undefined}>
      <Button size="s" variant="danger" onClick={ask}>Delete…</Button>
    </SetRow>
  )
}
