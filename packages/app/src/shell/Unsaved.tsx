import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CloudOff } from 'lucide-react'
import { backend } from '@devflow/backend'
import { can } from '@devflow/core/platform/can'
import { Button } from '@devflow/ui'
import { ago } from '@devflow/kit/data/format'
import { syncNow } from '@devflow/kit/workspace/syncNow'

/**
 * Where a browser keeps the data (the website), it can be cleared with the site's data, so changes that couldn't be
 * backed up are said on every page. Elsewhere the sidebar's line about the backup is enough.
 */
export const Unsaved = () => (can('whenClosed') ? null : <Banner />)

function Banner() {
  const status = useLiveQuery(() => backend.status(), [])
  const [busy, setBusy] = useState(false)
  if (!status || !(status.error || status.paused)) return null
  return (
    <div className="approval-banner" role="status">
      <span className="approval-banner-icon"><CloudOff size={16} /></span>
      <p><strong>{status.at ? `Last backed up ${ago(status.at)}` : 'Not backed up yet'}</strong>
        <span className="approval-banner-what">{status.error ?? 'Backup is paused.'} Until it works, changes are only in this browser.</span></p>
      {!status.paused && <Button size="s" variant="primary" loading={busy} onClick={() => { setBusy(true); void syncNow().finally(() => setBusy(false)) }}>Try again</Button>}
    </div>
  )
}
