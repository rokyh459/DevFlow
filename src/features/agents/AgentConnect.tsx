import React, { useEffect, useState } from 'react'
import { CheckCircle2, CircleDashed, Copy, PlugZap, RefreshCw, TriangleAlert } from 'lucide-react'
import type { BridgeStatus } from '../../background/mcpBridge'
import { ago, plural } from '../../app/format'
import { useUi } from '../../app/state'
import { Button } from '../../ui'
import { SetGroup, SetRow } from '../settings/parts'

const STATUS_KEY = 'devflow_mcp'

/** The MCP connection's state, kept in chrome.storage by the service worker. */
export function useBridgeStatus(): BridgeStatus | null {
  const [status, setStatus] = useState<BridgeStatus | null>(null)
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return
    chrome.storage.local.get(STATUS_KEY).then(r => setStatus((r[STATUS_KEY] as BridgeStatus) ?? null))
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[STATUS_KEY]) setStatus(changes[STATUS_KEY].newValue as BridgeStatus)
    }
    chrome.storage.onChanged.addListener(listen)
    return () => chrome.storage.onChanged.removeListener(listen)
  }, [])
  return status
}

/** One command, then DevFlow's tools are in the agent. Shows whether the helper runs and whether an agent is attached. */
export function AgentConnect() {
  const status = useBridgeStatus()
  const [checking, setChecking] = useState(false)
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined
  const command = `npx devflow-chrome-mcp install${id ? ` --extension-id ${id}` : ''}`
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied' }))
  const recheck = async () => {
    setChecking(true)
    await chrome.runtime.sendMessage({ type: 'devflow:mcp-connect' }).catch(() => {})
    setTimeout(() => setChecking(false), 600)
  }
  const ready = status?.state === 'ready'
  const agents = status?.agents ?? 0
  const state = !status ? { icon: <CircleDashed size={16} />, tone: '', title: 'Checking…', hint: '' }
    : ready && agents ? { icon: <CheckCircle2 size={16} />, tone: 'green', title: `${plural(agents, 'agent')} connected`, hint: status.lastTool && status.lastCallAt ? <>Last used <code>{status.lastTool}</code> {ago(status.lastCallAt)}.</> : 'Waiting for its first request.' }
      : ready ? { icon: <CircleDashed size={16} />, tone: 'green', title: 'Ready', hint: 'The helper runs. Start your agent and ask it to “plan this project in DevFlow”.' }
        : status.state === 'not-installed' ? { icon: <PlugZap size={16} />, tone: 'amber', title: 'Not set up', hint: 'Connect your agents once on each computer, in three steps.' }
          : { icon: <TriangleAlert size={16} />, tone: 'amber', title: 'The helper stopped', hint: status.error ? `Chrome said: ${status.error}` : 'Run the installer again, then press Check again.' }
  return (
    <SetGroup>
      <SetRow icon={state.icon} className={`agent-row ${state.tone}`} title={state.title} hint={state.hint}
        below={!ready && status && (
          <ol className="agent-steps">
            <li><strong>Run the installer in a terminal</strong>
              <p className="set-hint">It needs Node.js. It links Chrome to your agents and adds DevFlow’s tools to Claude Code; for Codex, Cursor and others it prints the line to add.</p>
              <div className="command"><code>{command}</code><Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={() => copy(command)}>Copy</Button></div></li>
            <li><strong>Check the connection</strong>
              <p className="set-hint">Come back here and press Check again.</p></li>
            <li><strong>Restart your agent</strong>
              <p className="set-hint">Then ask it to “plan this project in DevFlow”.</p></li>
          </ol>
        )}>
        <Button size="s" icon={<RefreshCw size={13} className={checking ? 'spin' : ''} />} onClick={recheck} disabled={checking}>Check again</Button>
      </SetRow>
    </SetGroup>
  )
}
