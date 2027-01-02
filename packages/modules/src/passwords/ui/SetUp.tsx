import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { backend } from '@devflow/backend'
import { liveRings } from '@devflow/core/secrets/rings'
import { getRings } from '@devflow/core/secrets/store'
import { Button, EmptyState, openWindow, WindowForm } from '@devflow/ui'
import { prepare } from '../store/master'
import { NewPassword } from './NewPassword'

const PATIENCE_MS = 15_000

/** Starts the first master password. Another device may have set one that isn't here yet, so a backup goes first. */
export function Begin({ onReady, quiet }: { onReady: () => void; /** Beside what matters more. */ quiet?: boolean }) {
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    // Without a connection, or a backup, there is nothing to wait for: two that meet later are put together.
    await Promise.race([backend.syncNow().catch(() => null), new Promise(done => setTimeout(done, PATIENCE_MS))])
    setBusy(false)
    if (!liveRings(await getRings()).length) onReady()
  }
  return <Button variant={quiet ? undefined : 'primary'} loading={busy} onClick={() => void start()}>Set a master password</Button>
}

export function SetUp() {
  const [ready, setReady] = useState(false)
  if (!ready) return <EmptyState art="locked" title="Keep your passwords here" actions={<Begin onReady={() => setReady(true)} />}>
    Encrypted on this device, also in your backup. AI agents can’t see them.</EmptyState>
  return <NewPassword framed label="Start" make={prepare} />
}

/** Where only a part of the page needs it. */
export const openSetUp = () => openWindow(close => (
  <WindowForm title="Set a master password"><p className="pw-notes">It opens everything in Passwords. Nobody can reset it.</p><NewPassword label="Start" make={prepare} done={close} /></WindowForm>
), { id: 'passwords-set-up', icon: <KeyRound size={16} />, private: true })
