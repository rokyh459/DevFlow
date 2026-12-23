import React, { useEffect, useState } from 'react'
import { Bug, CircleDot, RefreshCw } from 'lucide-react'
import { browserName, bugText, cleanUrl, problemLine, REPORT_KEY, type BugReport } from '../../core/bug/report'
import type { Doc, Task } from '../../core/model/schemas'
import { act, projectHref, useBusy, useProjects } from '../../app/hooks'
import { projectOptions } from '../../app/options'
import { plural } from '../../app/format'
import { navigate } from '../../app/router'
import { Page } from '../../app/Shell'
import { Button, Checkbox, Dropdown, EmptyState, Field, Ghost, Input, TextArea } from '../../ui'
import './bug.css'

/** The project a site's last bug went to: the next one is most likely the same. In this browser only. */
const LAST = 'devflow-bug-projects'
const lastFor = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST) ?? '{}') } catch { return {} } }
const siteOf = (url: string) => { try { return new URL(url).host } catch { return '' } }

function useReport() {
  const [report, setReport] = useState<BugReport | null>()
  useEffect(() => {
    const area = globalThis.chrome?.storage?.session
    if (!area) return setReport(null)
    void area.get(REPORT_KEY).then(r => setReport((r[REPORT_KEY] as BugReport) ?? null))
    const changed = (c: Record<string, chrome.storage.StorageChange>) => { if (c[REPORT_KEY]) setReport((c[REPORT_KEY].newValue as BugReport) ?? null) }
    chrome.storage.onChanged.addListener(changed)
    return () => chrome.storage.onChanged.removeListener(changed)
  }, [])
  return report
}
const EMPTY: BugReport = { id: '', at: '2026-01-01T00:00:00Z', url: 'http://localhost:3000/orders', title: '', tabId: null, windowId: null, shot: null, page: { width: 1280, height: 800, scale: 1, language: 'en' }, agent: 'Chrome/143 Linux', problems: null, recording: false }

/** What was collected on a page, before it becomes a task: nothing is saved until the person has seen it here. */
export function BugPage() {
  const report = useReport()
  return (
    <Page title="Report a bug" icon={Bug} narrow>
      {report === undefined ? <Ghost><Review report={EMPTY} /></Ghost> : report ? <Review key={report.id} report={report} />
        : <EmptyState art="search" title="Nothing to report yet">Right-click the page that has the bug and choose “Report a bug on this page”. DevFlow takes a picture of it and brings you here.</EmptyState>}
    </Page>
  )
}

function Review({ report: r }: { report: BugReport }) {
  const projects = useProjects() ?? [], site = siteOf(r.url), [error, setError] = useState(''), [busy, run] = useBusy()
  const [v, setV] = useState<{ title: string; what: string; projectId: string | null; shot: boolean }>(() => ({ title: '', what: '', projectId: lastFor()[site] ?? null, shot: true }))
  const [off, setOff] = useState<string[]>([])
  const problems = r.problems ?? [], kept = problems.filter(p => !off.includes(problemLine(p))), canRecord = /^https?:/.test(r.url) && r.tabId !== null
  const projectId = projects.some(p => p.id === v.projectId) ? v.projectId : null
  const record = async () => {
    setError('')
    // Chrome asks, and only for this site: soon after the click, or it won't.
    const site = new URL(r.url), origins = [`${site.protocol}//${site.hostname}/*`]
    const had = await chrome.permissions.contains({ origins }).catch(() => false)
    if (!had && !await chrome.permissions.request({ origins }).catch(() => false)) return setError(`Recording needs your permission for ${site.hostname}. It is given back when you stop.`)
    const done = await chrome.runtime.sendMessage({ type: 'devflow:record-start', had }) as { ok: boolean; error?: string }
    if (!done?.ok) setError(done?.error ?? 'Recording couldn’t start.')
  }
  const drop = async () => { await chrome.runtime.sendMessage({ type: 'devflow:record-stop' }).catch(() => {}); await chrome.storage.session.remove(REPORT_KEY); navigate('home') }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      let shot: Doc | null = null
      if (v.shot && r.shot) {
        const [, mime, data] = /^data:(image\/\w+);base64,(.+)$/.exec(r.shot) ?? []
        shot = await act<Doc>('doc.attach', { projectId, name: `Bug ${r.at.slice(0, 10)}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`, mime, data, embed: true }, { quiet: true, undo: false })
        if (!shot) return
      }
      const fields = { title: v.title.trim(), description: bugText(r, { what: v.what, problems: kept, shot: shot?.id }), sourceUrl: cleanUrl(r.url), labels: ['bug'] }
      const task = await act<Task>('task.create', { projectId, ...fields })
      if (!task) return
      if (site && projectId) localStorage.setItem(LAST, JSON.stringify({ ...lastFor(), [site]: projectId }))
      await chrome.storage.session.remove(REPORT_KEY)
      navigate(projectId ? projectHref(projectId, 'tasks') : 'inbox', { task: task.id })
    })
  }
  if (r.recording) return <EmptyState art="search" title="Recording" actions={<Button variant="primary" onClick={() => void chrome.runtime.sendMessage({ type: 'devflow:record-stop' })}>Stop</Button>}>Go to the tab and make the bug happen. {problems.length ? `${plural(problems.length, 'problem')} so far.` : 'Nothing has gone wrong yet.'}</EmptyState>
  return (
    <form className="card add-form bug-form" onSubmit={submit}>
      <Field label="Title" required><Input autoFocus value={v.title} placeholder="The total is wrong after a refund" onChange={e => setV({ ...v, title: e.target.value })} /></Field>
      <Field label="What happened"><TextArea rows={4} value={v.what} placeholder="What you did, what you expected and what you saw" onChange={e => setV({ ...v, what: e.target.value })} /></Field>
      <Field label="Project"><Dropdown value={projectId} allowEmpty="Unsorted" options={projectOptions(projects)} onChange={projectId => setV({ ...v, projectId })} /></Field>
      {r.shot && <div className="bug-shot"><Checkbox checked={v.shot} label="Add the picture" description="It is saved in your backup, with everything that can be seen in it." onChange={shot => setV({ ...v, shot })} />{v.shot && <img src={r.shot} alt="The page as it was" />}</div>}
      <dl className="bug-facts"><dt>Page</dt><dd>{cleanUrl(r.url)}</dd><dt>Browser</dt><dd>{browserName(r.agent)}</dd>{r.page && <><dt>Window</dt><dd>{r.page.width} × {r.page.height}</dd></>}</dl>
      <section className="bug-problems" aria-label="Errors in the page">
        <h2>Errors in the page {r.problems && <span className="muted">{problems.length}</span>}</h2>
        {!r.problems ? <p className="muted">Chrome can’t tell what went wrong before now. Record it: the page loads again, you make the bug happen, and DevFlow collects the errors and failed requests.</p>
          : !problems.length ? <p className="muted">Nothing went wrong while it recorded.</p>
          : <ul>{problems.map(p => { const line = problemLine(p); return <li key={line}><Checkbox checked={!off.includes(line)} aria-label={`Add: ${p.text}`} onChange={on => setOff(o => (on ? o.filter(x => x !== line) : [...o, line]))} /><pre className="mono">{line}</pre></li> })}</ul>}
        {canRecord && <div><Button icon={r.problems ? <RefreshCw size={14} /> : <CircleDot size={14} />} onClick={() => void record()}>{r.problems ? 'Record again' : 'Record the bug'}</Button></div>}
        {error && <p className="notice amber" role="alert"><span>{error}</span></p>}
      </section>
      <footer className="bug-end"><Button variant="ghost" onClick={() => void drop()}>Discard</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim()}>Add task</Button></footer>
    </form>
  )
}
