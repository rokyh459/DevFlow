import React, { useEffect, useState } from 'react'
import { CloudDownload, Plus } from 'lucide-react'
import type { Workspace } from '@devflow/core/workspace/registry'
import { openWorkspace } from '@devflow/kit/workspace/workspace'
import { Button, openWindow, Segmented, WindowForm } from '@devflow/ui'
import { NewWorkspace } from '../shared/NewWorkspace'
import '../shared/signin.css'
import { getApiAuth } from '@devflow/backend/api/account'
import { addNew, bring, fill, notHere } from '@devflow/backend/api/connect'
import type { ApiWorkspace } from '@devflow/backend/api/contract'

type How = 'new' | 'connect'
/** A window to add a workspace: a new one, or one the account has on the server. */
export const addWorkspace = (how: How) => { openWindow(close => <AddWorkspace start={how} close={close} />, { icon: how === 'new' ? <Plus size={16} /> : <CloudDownload size={16} /> }) }

function AddWorkspace({ start, close }: { start: How; close: () => void }) {
  const [how, setHow] = useState(start)
  const tabs = <Segmented label="Which workspace" value={how} onChange={setHow} options={[{ value: 'new', label: 'New' }, { value: 'connect', label: 'Connect existing' }]} />
  return how === 'new' ? <NewWorkspace tabs={tabs} close={close} about="Its own projects and settings, with the same sign-in." made={addNew} /> : <Existing tabs={tabs} close={close} />
}

function Existing({ tabs, close }: { tabs: React.ReactNode; close: () => void }) {
  const [found, setFound] = useState<ApiWorkspace[] | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { void getApiAuth().then(async a => setFound(a ? await notHere(a) : [])).catch(e => setError((e as Error).message)) }, [])
  const open = async (w: ApiWorkspace) => {
    setBusy(true); setError(null)
    try {
      const ws: Workspace = await bring(w, (await getApiAuth())!)
      void fill([ws])
      close()
      await openWorkspace(ws.id)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <WindowForm title="Connect a workspace" name="" onSubmit={e => e.preventDefault()} footer={<Button variant="ghost" onClick={close}>Cancel</Button>}>
      {tabs}
      {error && <p className="notice red" role="alert">{error}</p>}
      {!error && !found && <p className="win-about" role="status">Looking for your workspaces…</p>}
      {found?.length === 0 && <p className="win-about">All your workspaces are here already.</p>}
      {!!found?.length && <div className="signin-choices">{found.map(w => <button key={w.id} type="button" className="signin-choice" disabled={busy} onClick={() => void open(w)}><strong>{w.name}</strong><span>{w.role === 'owner' ? 'Yours' : 'Shared with you'}</span></button>)}</div>}
    </WindowForm>
  )
}
