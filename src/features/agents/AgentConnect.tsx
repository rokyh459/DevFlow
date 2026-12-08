import React, { useEffect, useState } from 'react'
import { CheckCircle2, CircleDashed, Copy, PlugZap, RefreshCw, TriangleAlert } from 'lucide-react'
import type { BridgeStatus } from '../../background/mcpBridge'
import { ago } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Button, Pill } from '../../ui'

const STATUS_KEY = 'devflow_mcp'

/** The MCP bridge's state, kept in chrome.storage by the service worker. */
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

const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied' }))

/**
 * Connect an AI agent: one command, then DevFlow's tools appear in the agent (Claude Code, Codex, Cursor…)
 * like Claude in Chrome's do. Shows whether the helper is installed and whether an agent is attached.
 */
export function AgentConnect() {
  const status = useBridgeStatus()
  const [checking, setChecking] = useState(false)
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined
  const command = `npx devflow-chrome-mcp install${id ? ` --extension-id ${id}` : ''}`
  const recheck = async () => {
    setChecking(true)
    await chrome.runtime.sendMessage({ type: 'devflow:mcp-connect' }).catch(() => {})
    setTimeout(() => setChecking(false), 600)
  }

  const ready = status?.state === 'ready'
  const agents = status?.agents ?? 0
  const badge = !status ? <Pill>Checking…</Pill>
    : ready && agents ? <Pill tone="green"><CheckCircle2 size={12} /> Connected · {agents} agent{agents === 1 ? '' : 's'}</Pill>
      : ready ? <Pill tone="green"><CircleDashed size={12} /> Ready · no agent running</Pill>
        : status.state === 'not-installed' ? <Pill tone="amber"><PlugZap size={12} /> Not set up</Pill>
          : <Pill tone="amber"><TriangleAlert size={12} /> Helper stopped</Pill>

  return (
    <div className="agent-connect">
      <div className="agent-connect-head">
        <div>
          <h3>Connect an AI agent</h3>
          <p className="muted">Claude Code, Codex, Cursor or any MCP client gets DevFlow’s tools: create and update tasks, search, link issues, undo. Like Claude in Chrome, but only for DevFlow.</p>
        </div>
        {badge}
      </div>

      {ready ? (
        <p className="agent-connect-note">
          {agents
            ? <>Agents can use DevFlow now.{status?.lastTool && status.lastCallAt && <> Last call: <code>{status.lastTool}</code> {ago(status.lastCallAt)}.</>}</>
            : <>Set up. Start (or restart) your agent and ask it to use DevFlow, e.g. “add a task to DevFlow: review the login PR”.</>}
        </p>
      ) : (
        <ol className="agent-steps">
          <li>
            <span>Run this once in a terminal (needs Node.js):</span>
            <span className="command">
              <code>{command}</code>
              <Button small variant="quiet" icon={<Copy size={12} />} onClick={() => copy(command)}>Copy</Button>
            </span>
            <span className="muted">It registers DevFlow with Chrome and adds the <code>devflow</code> server to Claude Code. For other agents it prints the line to add.</span>
          </li>
          <li>
            <span>Then check again here:</span>
            <span><Button small icon={<RefreshCw size={12} className={checking ? 'spin' : ''} />} onClick={recheck} disabled={checking}>Check again</Button></span>
          </li>
          <li><span>Restart your agent.</span></li>
        </ol>
      )}
      {status?.error && !ready && status.state !== 'not-installed' && <p className="muted agent-connect-note">Chrome said: {status.error}</p>}
    </div>
  )
}
