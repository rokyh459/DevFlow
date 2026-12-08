import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { PanelRight, Maximize2, Square, CornerDownLeft, Check } from 'lucide-react'
import { bootstrap } from '../core/bootstrap'
import { execute } from '../core/actions/registry'
import { currentLogin } from '../core/session'
import { db } from '../database/db'
import { IconButton, TaskCheck } from '../ui'
import { parseQuickAdd, todayIso } from '../features/tasks/TaskRow'

/** The toolbar popup: capture a thought without leaving the page, see what's next, stop the timer. */
export function Popup() {
  const [ws, setWs] = useState<string | null>(null)
  const [me, setMe] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const [tab, setTab] = useState<{ url?: string; title?: string } | null>(null)

  useEffect(() => {
    bootstrap().then(setWs)
    currentLogin().then(setMe)
    chrome.tabs?.query({ active: true, currentWindow: true }).then(([t]) => t && setTab({ url: t.url, title: t.title })).catch(() => {})
  }, [])

  const today = todayIso()
  const tasks = useLiveQuery(async () => !ws ? [] : (await db.tasks.where('workspaceId').equals(ws).toArray())
    .filter(t => !t.deletedAt && !t.parentId && t.status !== 'Cancelled' && (t.today || (t.dueDate && t.dueDate <= today)) && (t.status !== 'Done' || t.completedAt?.slice(0, 10) === today))
    .sort((a, b) => Number(a.status === 'Done') - Number(b.status === 'Done') || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9')), [ws])
  const running = useLiveQuery(async () => !ws ? null : (await db.timeEntries.where('workspaceId').equals(ws).toArray()).find(e => !e.endAt && !e.deletedAt && e.createdBy === me) ?? null, [ws, me])
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const capture = async (e: React.FormEvent, withPage = false) => {
    e.preventDefault()
    const { title, fields } = parseQuickAdd(text)
    if (!title) return
    await execute('task.capture', { title, sourceUrl: withPage ? tab?.url ?? null : null })
    if (Object.keys(fields).length) {
      const last = (await db.tasks.where('workspaceId').equals(ws!).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      if (last) await execute('task.update', { id: last.id, ...fields })
    }
    setText('')
    setSaved(title)
    setTimeout(() => setSaved(null), 1800)
  }

  const openPanel = async () => {
    const win = await chrome.windows.getCurrent()
    await chrome.sidePanel.open({ windowId: win.id! })
    window.close()
  }
  const openTab = () => { chrome.tabs.create({ url: chrome.runtime.getURL('index.html#/today') }); window.close() }
  const runningTask = running && tasks?.find(t => t.id === running.taskId)
  const elapsed = running ? Math.max(0, Math.floor((now - Date.parse(running.startAt)) / 1000)) : 0

  return (
    <div className="popup">
      <header className="popup-head">
        <span className="ws-mark">DF</span>
        <strong>DevFlow</strong>
        <span style={{ flex: 1 }} />
        <IconButton small label="Open side panel" onClick={openPanel}><PanelRight size={14} /></IconButton>
        <IconButton small label="Open in a tab" onClick={openTab}><Maximize2 size={14} /></IconButton>
      </header>

      <form className="popup-capture" onSubmit={capture}>
        <input className="input" autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Capture to Inbox…" aria-label="Capture to Inbox" />
        <div className="popup-capture-foot">
          {saved ? <span className="popup-saved"><Check size={12} /> Added to Inbox</span>
            : <span className="faint">Enter to save{tab?.url?.startsWith('http') ? ' · ' : ''}</span>}
          {!saved && tab?.url?.startsWith('http') && (
            <button type="button" className="link-button" onClick={e => capture(e, true)} disabled={!text.trim()}>save with this page</button>
          )}
          <CornerDownLeft size={12} className="faint" style={{ marginLeft: 'auto' }} />
        </div>
      </form>

      {running && (
        <div className="timer-chip">
          <span className="timer-time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
          <span className="timer-task">{runningTask?.title ?? running.note ?? 'Timer running'}</span>
          <IconButton small label="Stop timer" onClick={() => execute('timer.stop', {})}><Square size={12} /></IconButton>
        </div>
      )}

      <section className="popup-today">
        <div className="section-head"><h2>Today <span className="count">{tasks?.filter(t => t.status !== 'Done').length ?? ''}</span></h2></div>
        <div className="rows">
          {tasks?.slice(0, 7).map(t => (
            <div key={t.id} className="row">
              <TaskCheck status={t.status} title={t.title} onToggle={() => execute('task.update', { id: t.id, status: t.status === 'Done' ? 'Todo' : 'Done' })} />
              <div className="row-main"><span className={`row-title ${t.status === 'Done' ? 'done' : ''}`}>{t.title}</span></div>
            </div>
          ))}
          {tasks && !tasks.length && <p className="muted popup-empty">Nothing planned for today.</p>}
        </div>
      </section>
    </div>
  )
}
