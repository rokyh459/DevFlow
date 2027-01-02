import { useState } from 'react'
import { Copy, Download, RefreshCw, Unplug } from 'lucide-react'
import { installCommand } from '@devflow/core/databases/client'
import { Button, EmptyState } from '@devflow/ui'
import { useUi } from '../data/state'
import type { HelperState } from './shared'
import './computer.css'

/** Where the desktop app is downloaded. Offered on Linux: the only one that sets the helper up by itself so far. */
const DOWNLOADS = 'https://devflow.prodigycorp.workers.dev/#download'
const appHasHelper = () => /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)

/** The helper isn't there, or is from before databases: how to get it, once per computer. */
export function HelperSetup({ helper, check, why = 'Databases need' }: { helper: HelperState; check: (fresh?: boolean) => Promise<void>; /** What needs it. */ why?: string }) {
  const [busy, setBusy] = useState(false)
  const again = async () => { setBusy(true); await check(true); setBusy(false) }
  const command = installCommand('--no-claude'), offer = document.documentElement.dataset.platform !== 'desktop' && appHasHelper()
  const copy = () => navigator.clipboard.writeText(command).then(() => useUi.getState().toast({ text: 'Copied' }))
  return (
    <div className="db-setup">
      <EmptyState art="link" title={helper.state === 'old' ? 'Update DevFlow’s helper' : 'Connect DevFlow to this computer'}
        actions={<>
          {offer && <Button variant="primary" icon={<Download size={14} />} onClick={() => window.open(DOWNLOADS, '_blank', 'noopener')}>Get the desktop app</Button>}
          <Button icon={<RefreshCw size={14} />} loading={busy} onClick={again}>Check again</Button>
        </>}>
        {why} a small helper on this computer. Your data stays here.
        {offer && ' The desktop app includes it.'}
      </EmptyState>
      <ol className="agent-steps db-steps">
        <li><strong>{offer ? 'Or run this in a terminal' : 'Run this in a terminal'}</strong>
          <p className="set-hint">Needs Node.js 22.13 or newer.</p>
          <div className="command"><code>{command}</code><Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={copy}>Copy</Button></div></li>
        <li><strong>Come back here</strong>{why === 'Databases need' && <p className="set-hint">DevFlow then finds your local databases.</p>}</li>
      </ol>
      {helper.state === 'broken' && <p className="notice red" role="alert"><Unplug size={15} /><span>{helper.message}</span></p>}
    </div>
  )
}

