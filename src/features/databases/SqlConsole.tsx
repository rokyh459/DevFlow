import React, { useMemo, useRef, useState } from 'react'
import { BookmarkPlus, Bookmark, Download, History, Play, Square, Trash2, TriangleAlert, Waypoints } from 'lucide-react'
import { db, type DbQuery, type DbServer } from '../../core/databases/client'
import { openForm } from '../../app/FormDialog'
import { useUi } from '../../app/state'
import { ago, download, plural } from '../../app/format'
import { Button, IconButton, Kbd, Menu, Popover } from '../../ui'
import { Grid } from './Grid'
import { SqlEditor, type EditorHandle } from './SqlEditor'
import { refreshDb, useLoad } from './shared'
import { dropQuery, history, holdsSecret, keepQuery, keptQueries, remember, sqlKey } from './sql'
import { csvOf, jsonOf } from './text'

const READS = /^(select|show|explain|describe|desc|with|table|values|pragma)\b/i

/** Statements typed by hand: the selection, or all of it, with Ctrl+Enter. What was typed is kept per database on this computer. */
export function SqlConsole({ server, database, start = '' }: { server: DbServer; database: string; start?: string }) {
  const key = sqlKey(server, database)
  const [text, setText] = useState(() => localStorage.getItem(key) ?? start)
  const [out, setOut] = useState<DbQuery | null>(null)
  const [busy, setBusy] = useState(false)
  const [kept, setKept] = useState(() => keptQueries(server))
  const editor = useRef<EditorHandle | null>(null)
  const tables = useLoad(`schema:${server.id}:${database}`, () => db.schema(server, database))
  // Every table by its name, and the ones outside public under their schema, for the suggestions.
  const schema = useMemo(() => {
    const all: Record<string, string[] | Record<string, string[]>> = {}
    for (const t of tables.data ?? []) {
      const columns = t.columns.map(c => c.name)
      if (t.schema && t.schema !== 'public') ((all[t.schema] ??= {}) as Record<string, string[]>)[t.name] = columns
      else all[t.name] = columns
    }
    return all
  }, [tables.data])
  const edit = (v: string) => { setText(v); if (holdsSecret(v)) localStorage.removeItem(key); else localStorage.setItem(key, v) }
  const run = async (explain = false) => {
    const part = (editor.current?.part() || text).trim()
    if (!part || busy) return
    const sql = !explain ? part : server.engine === 'sqlite' ? `EXPLAIN QUERY PLAN ${part}` : `EXPLAIN ${part}`
    setBusy(true)
    try {
      const r = await db.query(server, database, sql)
      setOut(r)
      if (!explain) remember(server, database, { sql: part, at: new Date().toISOString(), ms: r.ms, ok: !r.error })
      // Only what may have changed something makes the lists read again.
      if (!explain && part.split(';').some(s => s.trim() && !READS.test(s.replace(/^(\s|--.*\n|\/\*[\s\S]*?\*\/)+/, '')))) refreshDb()
    } catch (e) { setOut({ results: [], ms: 0, error: { message: (e as Error).message, code: null, position: null } }) }
    setBusy(false)
  }
  const stop = () => db.cancel(server, database).then(r => { if (!r.stopped) useUi.getState().toast({ text: 'This engine can’t stop a running statement' }) }, e => useUi.getState().toast({ text: (e as Error).message, tone: 'error' }))
  const keep = () => openForm({
    title: 'Save query', icon: <BookmarkPlus size={16} />, submitLabel: 'Save', fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'Orders this month' }],
    onSubmit: ({ name }) => { keepQuery(server, { name, sql: editor.current?.part() || text }); setKept(keptQueries(server)) },
  })
  const mac = /Mac/.test(navigator.platform)
  return (
    <div className="db-sql">
      <div className="db-sql-editor">
        <SqlEditor value={text} onChange={edit} onRun={() => void run()} engine={server.engine} schema={schema} handle={editor} hint={server.engine === 'sqlite' ? 'One SQLite statement at a time' : `SELECT * FROM … runs in ${database}`} />
        <div className="db-sql-bar">
          <Popover label="History" placement="bottom-start" width="30rem" trigger={p => <IconButton small label="History" {...p}><History size={15} /></IconButton>}>
            {close => <Picks none="What you run here is listed, newest first." items={history(server, database).map(h => ({ sql: h.sql, about: `${ago(h.at)} · ${h.ok ? `${h.ms.toLocaleString()} ms` : 'failed'}` }))} pick={sql => { edit(sql); close() }} />}
          </Popover>
          <Popover label="Saved queries" placement="bottom-start" width="30rem" trigger={p => <IconButton small label="Saved queries" {...p}><Bookmark size={15} /></IconButton>}>
            {close => <Picks none="Save a query to have it at hand in every database of this server." items={kept.map(k => ({ name: k.name, sql: k.sql }))} pick={sql => { edit(sql); close() }} drop={name => { dropQuery(server, name); setKept(keptQueries(server)) }} />}
          </Popover>
          <IconButton small label="Save this query" disabled={!text.trim()} onClick={keep}><BookmarkPlus size={15} /></IconButton>
          <span className="faint db-sql-keys"><Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd> <Kbd>Enter</Kbd> runs it, or only what is selected</span>
          <span className="page-spacer" />
          <Button size="s" variant="ghost" icon={<Waypoints size={13} />} disabled={busy || !text.trim()} onClick={() => run(true)}>Explain</Button>
          {busy && server.engine !== 'sqlite' ? <Button size="s" variant="danger" icon={<Square size={12} />} onClick={stop}>Stop</Button>
            : <Button variant="primary" size="s" icon={<Play size={13} />} loading={busy} onClick={() => run()} disabled={!text.trim()}>Run</Button>}
        </div>
      </div>
      {out && <Results out={out} />}
    </div>
  )
}

function Picks({ items, none, pick, drop }: { items: { name?: string; sql: string; about?: string }[]; none: string; pick: (sql: string) => void; drop?: (name: string) => void }) {
  if (!items.length) return <p className="muted db-picks-none">{none}</p>
  return (
    <ul className="db-picks">
      {items.map((i, n) => (
        <li key={i.name ?? n}>
          <button type="button" onClick={() => pick(i.sql)}>{i.name && <strong>{i.name}</strong>}<code>{i.sql.replace(/\s+/g, ' ').slice(0, 200)}</code>{i.about && <span className="faint">{i.about}</span>}</button>
          {drop && <IconButton small label={`Delete ${i.name}`} onClick={() => drop(i.name!)}><Trash2 size={13} /></IconButton>}
        </li>
      ))}
    </ul>
  )
}

/** One column of lines is a plan or a definition: text reads better than a table of one column. */
const isLines = (columns: { name: string }[]) => columns.length === 1 && columns[0].name === 'QUERY PLAN'

function Results({ out }: { out: DbQuery }) {
  const many = out.results.length > 1
  return (
    <div className="db-results" aria-live="polite">
      {out.results.map((r, i) => (
        <section key={i} className="db-result">
          <header className="db-result-head">
            <strong>{many ? `${i + 1}. ` : ''}{r.command}</strong>
            <span className="muted">
              {r.rows ? `${plural(r.total ?? r.rows.length, 'row')}${r.truncated ? `, the first ${r.rows.length.toLocaleString()} shown` : ''}`
                : r.affected !== null && r.affected !== undefined ? `${plural(r.affected, 'row')} changed` : 'Done'}
              {i === out.results.length - 1 && !out.error ? ` · ${out.ms.toLocaleString()} ms` : ''}
            </span>
            <span className="page-spacer" />
            {r.rows && r.rows.length > 0 && <Menu label="Download the result" placement="bottom-end" items={[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }]}
              onPick={(f: string) => download(`result-${i + 1}.${f}`, f === 'csv' ? csvOf(r.columns, r.rows!) : jsonOf(r.columns, r.rows!), f === 'csv' ? 'text/csv' : 'application/json')}
              trigger={p => <Button size="s" variant="ghost" icon={<Download size={13} />} {...p}>Download</Button>} />}
          </header>
          {r.rows && (!r.rows.length ? <p className="faint">No rows.</p> : isLines(r.columns) ? <pre className="db-code">{r.rows.map(x => x[0]).join('\n')}</pre>
            : <Grid label={`Result ${i + 1}`} columns={r.columns} rows={r.rows.length > 500 ? r.rows.slice(0, 500) : r.rows} maxHeight="28rem" />)}
          {r.rows && r.rows.length > 500 && <p className="faint">The first 500 are drawn here; a download has all {r.rows.length.toLocaleString()}.</p>}
        </section>
      ))}
      {out.error && <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{out.error.message}{out.error.code ? <span className="faint"> ({out.error.code})</span> : null}</span></p>}
    </div>
  )
}
