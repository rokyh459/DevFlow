import React, { useState } from 'react'
import { CircleDashed, Code2, Fingerprint, KeyRound, MoreHorizontal, Plus, Trash2, X } from 'lucide-react'
import { addColumns, changeColumn, findRelation, relate, removeColumn, removeTable, renameTable, setColor, unrelate, type Edit } from '../../core/erd/edit'
import { parseErd, type Erd, type ErdColumn, type ErdRelation, type ErdTable, type RelationKind } from '../../core/erd/parse'
import { Button, Dropdown, IconButton, Input, Menu, cx } from '../../ui'
import { useSideWidth } from '../databases/diagram/SideGrip'

type Change = (make: (text: string, erd: Erd) => Edit[]) => boolean
const SWATCHES = [['red', 'Red'], ['orange', 'Amber'], ['green', 'Green'], ['blue', 'Blue'], ['purple', 'Violet']] as const
const TONE: Record<string, string> = { red: 'red', orange: 'amber', green: 'green', blue: 'blue', purple: 'violet', pink: 'red', yellow: 'amber', teal: 'green', cyan: 'blue', violet: 'violet', indigo: 'violet', amber: 'amber' }
const KINDS: { value: RelationKind; label: string }[] = [{ value: '>', label: 'Many to one' }, { value: '<', label: 'One to many' }, { value: '-', label: 'One to one' }, { value: '<>', label: 'Many to many' }]
/** The line between two tables, with its ends as they are on the canvas: a fork for many, a bar for one. */
function Line({ kind }: { kind: RelationKind }) {
  const from = kind === '>' || kind === '<>' ? 'M1 2L9 6.5L1 11' : 'M5 2.5v8', to = kind === '<' || kind === '<>' ? 'M29 2L21 6.5L29 11' : 'M25 2.5v8'
  return <svg className="erd-line" width="30" height="13" viewBox="0 0 30 13" aria-hidden="true"><path d={`M1 6.5H29${from}${to}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
}
const FLIP: Record<RelationKind, RelationKind> = { '<': '>', '>': '<', '-': '-', '<>': '<>' }

/** A field that says what was typed once it is left or Enter is pressed. Escape puts back what was there. */
function Commit({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null)
  const done = () => { if (draft !== null && draft.trim() !== value) onCommit(draft.trim()); setDraft(null) }
  return <Input size="s" {...rest} value={draft ?? value} onChange={e => setDraft(e.target.value)} onBlur={done}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done() } else if (e.key === 'Escape' && draft !== null) { e.preventDefault(); e.stopPropagation(); setDraft(null) } }} />
}

/** The picked table, to change without writing. Everything here becomes a change in the text. */
export function TablePanel({ erd, table, change, close, goTo, toCode }: { erd: Erd; table: ErdTable; change: Change; close: () => void; goTo: (id: string) => void; toCode: () => void }) {
  const [fresh, setFresh] = useState('')
  const relations = erd.relations.filter(r => r.left.table === table.name || r.right.table === table.name)
  const edit = (name: string, patch: Parameters<typeof changeColumn>[4]) => change((text, now) => (patch.name && now.byName.get(table.name)?.columns.some(c => c.name === patch.name) ? [] : changeColumn(text, now, table.name, name, patch)))
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    // The same words as in the text: a name, a type, then pk, unique or null.
    const made = parseErd(`t {\n${fresh.replace(/[{}\n]/g, ' ')}\n}`).tables[0]?.columns[0]
    if (made && !table.columns.some(c => c.name === made.name) && change((text, now) => { const t = now.byName.get(table.name); return t ? addColumns(text, t, [made]) : [] })) setFresh('')
  }
  const { grip, style } = useSideWidth()
  return (
    <aside className="db-dia-side erd-side" aria-label={table.name} style={style}>
      {grip}
      <header>
        <Commit className="erd-name" aria-label="Name of the table" value={table.name} onCommit={v => { if (v) change((text, now) => (now.byName.has(v) ? [] : renameTable(now, table.name, v))) }} />
        <IconButton small label="Close" onClick={close}><X size={14} /></IconButton>
      </header>
      <div className="edge-y">
        <div className="erd-swatches" role="group" aria-label="Colour">
          <button type="button" className="none" aria-label="No colour" title="No colour" aria-pressed={!table.color} onClick={() => change((text, now) => setColor(text, now.byName.get(table.name)!, null))} />
          {SWATCHES.map(([name, label]) => <button key={name} type="button" aria-label={label} title={label} style={{ '--tone': `var(--${TONE[name]})` } as React.CSSProperties} aria-pressed={TONE[table.color ?? ''] === TONE[name]}
            onClick={() => change((text, now) => setColor(text, now.byName.get(table.name)!, name))} />)}
        </div>
        <h4 className="label">Columns</h4>
        <ul className="erd-columns">{table.columns.map(c => <ColumnRow key={c.name} column={c} edit={p => edit(c.name, p)} remove={() => change((text, now) => removeColumn(text, now, table.name, c.name))} />)}</ul>
        <form className="erd-new" onSubmit={add}>
          <Input size="s" value={fresh} onChange={e => setFresh(e.target.value)} placeholder="email string unique" aria-label="New column: its name, type, and pk, unique or null" />
          <IconButton small type="submit" label="Add column" disabled={!fresh.trim()}><Plus size={14} /></IconButton>
        </form>
        <h4 className="label">Relations</h4>
        {relations.length ? <ul className="erd-relations">{relations.map((r, i) => <RelationRow key={i} relation={r} table={table.name} change={change} goTo={goTo} />)}</ul>
          : <p className="muted">Pull a line from either end of a column to another table.</p>}
        <Relate erd={erd} table={table} change={change} />
      </div>
      <footer>
        <Button size="s" icon={<Code2 size={14} />} onClick={toCode}>Show in code</Button>
        <IconButton small label={`Delete ${table.name}`} onClick={() => { close(); change((text, now) => removeTable(text, now, table.name)) }}><Trash2 size={14} /></IconButton>
      </footer>
    </aside>
  )
}

function ColumnRow({ column: c, edit, remove }: { column: ErdColumn; edit: (p: Parameters<typeof changeColumn>[4]) => void; remove: () => void }) {
  const said = [c.unique && 'unique', c.nullable && 'may be empty'].filter(Boolean).join(', ')
  return (
    <li>
      <button type="button" className={cx('erd-key', c.pk && 'on')} aria-pressed={c.pk} title={c.pk ? 'The table’s key' : 'Make it the table’s key'} aria-label={`${c.name}: key`} onClick={() => edit({ pk: !c.pk })}><KeyRound size={13} /></button>
      <Commit ghost aria-label={`Name of ${c.name}`} value={c.name} onCommit={v => { if (v) edit({ name: v }) }} />
      <Commit ghost className="erd-type" aria-label={`Type of ${c.name}`} placeholder="type" value={c.type} title={[c.type, said].filter(Boolean).join(' · ')} onCommit={v => edit({ type: v })} />
      <Menu label={`More for ${c.name}`} placement="bottom-end" onPick={v => (v === 'remove' ? remove() : v === 'unique' ? edit({ unique: !c.unique }) : edit({ nullable: !c.nullable }))} items={[
        { value: 'unique', label: 'Unique', icon: <Fingerprint size={14} />, checked: c.unique }, { value: 'null', label: 'May be empty', icon: <CircleDashed size={14} />, checked: c.nullable }, 'divider',
        { value: 'remove', label: 'Delete column', icon: <Trash2 size={14} />, danger: true }]} trigger={p => <IconButton small label={`More for ${c.name}`} {...p}><MoreHorizontal size={14} /></IconButton>} />
    </li>
  )
}

function RelationRow({ relation: r, table, change, goTo }: { relation: ErdRelation; table: string; change: Change; goTo: (id: string) => void }) {
  // Told from this table, whichever way round it was written.
  const here = r.left.table === table ? r.left : r.right, there = here === r.left ? r.right : r.left, kind = here === r.left ? r.kind : FLIP[r.kind]
  const count = (k: RelationKind) => `${k === '>' || k === '<>' ? 'many' : 'one'} ${table} · ${k === '<' || k === '<>' ? 'many' : 'one'} ${there.table}`
  return (
    <li>
      <span className="erd-end" title={`${table}${here.column ? `.${here.column}` : ''}`}>{here.column ?? table}</span>
      <Line kind={kind} />
      <button type="button" className="erd-goto" title={`Go to ${there.table}${there.column ? `.${there.column}` : ''}`} onClick={() => goTo(there.table)}><strong>{there.table}</strong>{there.column && <span>.{there.column}</span>}</button>
      <IconButton small label={`Delete the relation with ${there.table}`} onClick={() => change((text, now) => { const x = findRelation(now, here, there); return x ? unrelate(text, x) : [] })}><X size={14} /></IconButton>
      <div className="erd-kind"><Dropdown size="s" searchable={false} label={`Kind of the relation with ${there.table}`} value={kind} options={KINDS.map(k => ({ ...k, description: count(k.value) }))} onChange={v => { if (v) change((text, now) => relate(text, now, here, v as RelationKind, there)) }} /></div>
    </li>
  )
}

/** The same as pulling a line, for the keyboard and small screens. */
function Relate({ erd, table, change }: { erd: Erd; table: ErdTable; change: Change }) {
  const [column, setColumn] = useState<string | null>(null)
  const ends = erd.tables.filter(t => t.name !== table.name).flatMap(t => t.columns.filter(c => c.pk || c.unique).map(c => ({ value: JSON.stringify([t.name, c.name]), label: `${t.name}.${c.name}` })))
  if (!ends.length || !table.columns.length) return null
  return (
    <div className="erd-relate">
      <Dropdown size="s" label="Column that points at another table" placeholder="Column" value={column} options={table.columns.map(c => ({ value: c.name, label: c.name }))} onChange={setColumn} />
      <Dropdown size="s" label="What it points at" placeholder="points at…" disabled={!column} value={null} options={ends} onChange={v => { if (v && column) { const [t, c] = JSON.parse(v); change((text, now) => relate(text, now, { table: table.name, column }, '>', { table: t, column: c })); setColumn(null) } }} />
    </div>
  )
}
