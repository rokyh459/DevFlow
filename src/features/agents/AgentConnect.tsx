import React, { useEffect, useState } from 'react'
import { CheckCircle2, CircleDashed, Copy, PlugZap, RefreshCw, TriangleAlert } from 'lucide-react'
import type { BridgeStatus } from '../../background/mcpBridge'
import { ago, plural } from '../../app/format'
import { useUi } from '../../app/state'
import { Button, Pill } from '../../ui'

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
  return (
    <div className="agent-connect">
      <p className="agent-state">
        {!status ? <Pill>Checking…</Pill> : ready && agents ? <Pill tone="green"><CheckCircle2 size={12} />{plural(agents, 'agent')} connected</Pill>
          : ready ? <Pill tone="green"><CircleDashed size={12} />Ready</Pill> : status.state === 'not-installed' ? <Pill tone="amber"><PlugZap size={12} />Not set up</Pill>
            : <Pill tone="amber"><TriangleAlert size={12} />Helper stopped</Pill>}
        {ready && <span className="muted">{agents ? status?.lastTool && status.lastCallAt ? <>Last used <code>{status.lastTool}</code> {ago(status.lastCallAt)}.</> : 'Waiting for its first request.' : 'Start your agent and ask it to “plan this project in DevFlow”.'}</span>}
      </p>
      {!ready && (
        <ol className="agent-steps">
          <li><span>Run this once in a terminal (it needs Node.js):</span>
            <span className="command"><code>{command}</code><Button small variant="quiet" icon={<Copy size={12} />} onClick={() => copy(command)}>Copy</Button></span>
            <span className="muted">It connects Chrome to your agents and adds DevFlow’s tools and skill to Claude Code. For Codex, Cursor and others it prints the line to add.</span></li>
          <li><span>Come back and check:</span><span><Button small icon={<RefreshCw size={12} className={checking ? 'spin' : ''} />} onClick={recheck} disabled={checking}>Check again</Button></span></li>
          <li><span>Restart your agent.</span></li>
        </ol>
      )}
      {status?.error && !ready && status.state !== 'not-installed' && <p className="muted">Chrome said: {status.error}</p>}
    </div>
  )
}
