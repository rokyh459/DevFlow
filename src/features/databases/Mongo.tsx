import React, { useState } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { confirmAction } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href } from '../../app/router'
import { db, type DbServer } from '../../core/databases/client'
import { Button, Field, IconButton, Input, Select, TextArea } from '../../ui'
import { openServerForm } from './ServerForm'
import { change, refreshDb, useLoad } from './shared'

export function MongoPage({ server }: { server: DbServer }) {
  const [database, setDatabase] = useState('')
  const [table, setTable] = useState('')
  const databases = useLoad(server.id, () => db.databases(server))
  const collections = useLoad(database || null, () => db.tables(server, database))
  const error = databases.error || collections.error
  const options = (list?: { name: string }[]) => (list ?? []).map(({ name }) => ({ value: name, label: name }))
  return (
    <Page title={server.name} crumbs={[{ label: 'MongoDB', href: href('databases/mongodb') }]}
      actions={<><IconButton label="Refresh" onClick={refreshDb}><RefreshCw size={15} /></IconButton>
        <Button icon={<Pencil size={14} />} onClick={() => openServerForm({ server })}>Edit connection</Button></>}>
      <div className="form-grid">
        <Field className="half" label="Database">
          <Select label="Database" value={database} options={options(databases.data)} placeholder={databases.loading ? 'Connecting…' : 'Choose database'}
            onChange={v => { setDatabase(v ?? ''); setTable('') }} />
        </Field>
        <Field className="half" label="Collection">
          <Select label="Collection" value={table} options={options(collections.data)} disabled={!database} placeholder="Choose collection" onChange={v => setTable(v ?? '')} />
        </Field>
      </div>
      {error && <p role="alert" className="notice red">{error.message}</p>}
      {database && table ? <Documents key={JSON.stringify([database, table])} server={server} database={database} table={table}
        editable={collections.data?.find(c => c.name === table)?.kind === 'table'} />
        : !error && <p className="muted">Choose a database and collection to browse documents.</p>}
    </Page>
  )
}

function Documents({ server, database, table, editable }: { server: DbServer; database: string; table: string; editable: boolean }) {
  const [input, setInput] = useState('{}')
  const [filter, setFilter] = useState('{}')
  const [offset, setOffset] = useState(0)
  const [draft, setDraft] = useState<{ id?: string; json: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const result = useLoad(JSON.stringify([offset, filter]), () => db.documents(server, database, table, 'find', filter, offset))
  const save = async () => {
    if (!draft || busy) return
    setBusy(true)
    if (await change(() => db.documents(server, database, table, draft.id ? 'replace' : 'insert', draft.json, 0, draft.id), 'Document saved')) setDraft(null)
    setBusy(false)
  }
  const remove = (id: string) => confirmAction('Delete this document?', 'This permanently deletes the document from ' + table + '.', 'Delete', async () => {
    if (await change(() => db.documents(server, database, table, 'delete', '{}', 0, id), 'Document deleted')) {
      if (offset && result.data?.documents.length === 1) setOffset(offset - 25)
    }
  })
  return (
    <section className="db-section">
      <form className="db-section-head" onSubmit={e => { e.preventDefault(); setFilter(input || '{}'); setOffset(0); result.reload() }}>
        <Input aria-label="JSON filter" value={input} onChange={e => setInput(e.target.value)} spellCheck={false} />
        <Button type="submit" loading={result.loading}>Find</Button>
        {editable && <Button variant="primary" icon={<Plus size={14} />} disabled={!!draft} onClick={() => setDraft({ json: '{}' })}>Add document</Button>}
      </form>
      {draft && <div className="db-section">
        <Field label={draft.id ? 'Edit document' : 'New document'} hint="Use MongoDB Extended JSON. Keep the original _id when editing.">
          <TextArea className="code-edit" rows={10} value={draft.json} spellCheck={false} onChange={e => setDraft({ ...draft, json: e.target.value })} />
        </Field>
        <div className="db-section-head">
          <Button variant="primary" loading={busy} onClick={save}>Save document</Button>
          <Button disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
        </div>
      </div>}
      {result.error && <p className="notice red" role="alert">{result.error.message}</p>}
      {result.data && !result.data.documents.length && <p className="muted">No documents match this filter.</p>}
      {result.data?.documents.map(({ id, json }, index) => (
        <article className="db-document" key={id ?? index}>
          <pre>{JSON.stringify(JSON.parse(json), null, 2)}</pre>
          {editable && id && <>
            <IconButton label="Edit document" disabled={!!draft} onClick={() => setDraft({ id, json: JSON.stringify(JSON.parse(json), null, 2) })}><Pencil size={15} /></IconButton>
            <IconButton label="Delete document" disabled={!!draft} onClick={() => remove(id)}><Trash2 size={15} /></IconButton>
          </>}
        </article>
      ))}
      {(offset > 0 || result.data?.more) && <div className="db-section-head">
        <Button disabled={!offset} onClick={() => setOffset(offset - 25)}>Previous</Button>
        <Button disabled={!result.data?.more} onClick={() => setOffset(offset + 25)}>Next</Button>
      </div>}
    </section>
  )
}
