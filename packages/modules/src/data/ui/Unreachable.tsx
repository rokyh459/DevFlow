import React, { useState } from 'react'
import { Pencil, Play, RefreshCw } from 'lucide-react'
import type { DbServer } from '@devflow/core/databases/client'
import { Button, EmptyState } from '@devflow/ui'
import { scanNow, startContainer, useContainer } from '@devflow/kit/computer/scan'
import { openServerForm } from './ServerForm'

/** In place of a server that can't be reached: why, when its container or Docker is the reason, and the way out. */
export function Unreachable({ server, title, error, loading, reload }: { server: DbServer; title: string; error: string; loading: boolean; reload: () => void }) {
  const state = useContainer(server)
  const [starting, setStarting] = useState(false)
  const start = async () => { setStarting(true); await startContainer(server); setStarting(false) }
  const again = () => { void scanNow(); reload() }
  const name = <strong>{server.container}</strong>
  const edit = (main?: boolean) => <Button variant={main ? 'primary' : undefined} icon={<Pencil size={14} />} onClick={() => openServerForm({ server })}>Edit connection</Button>
  const retry = (main?: boolean) => <Button variant={main ? 'primary' : undefined} icon={<RefreshCw size={14} />} loading={loading} onClick={again}>Try again</Button>
  if (state === 'stopped') return <EmptyState art="offline" title="Its container is stopped" actions={<><Button variant="primary" icon={<Play size={14} />} loading={starting} onClick={start}>Start container</Button>{edit()}</>}>This server runs in the Docker container {name}. Start it to connect.</EmptyState>
  if (state === 'off') return <EmptyState art="offline" title="Docker isn’t running" actions={<>{retry(true)}{edit()}</>}>This server runs in the Docker container {name}. Start Docker, then the container.</EmptyState>
  if (state === 'gone') return <EmptyState art="missing" title="Its container is gone" actions={<>{edit(true)}{retry()}</>}>Docker has no container called {name} any more. Create it again, or change the connection.</EmptyState>
  return <EmptyState art="offline" title={title} actions={<>{edit(true)}{retry()}</>}>{error}</EmptyState>
}
