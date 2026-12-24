import React, { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Clock, Copy, Eraser, KeyRound, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, TriangleAlert, Unplug, X } from 'lucide-react'
import { db, redis, type DbServer, type RedisKey, type RedisReply, type RedisValue } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, setParams, useRoute } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { fileSize, plural } from '../../app/format'
import { Button, EmptyState, Ghost, IconButton, Input, Menu, Pill, SearchField, Segmented, Select, TextArea, cx, type Tone } from '../../ui'
import { openCredentials } from './Credentials'
import { Reveal, Tree, TreeGhost } from './Pane'
import { useHoldSnapshot } from '../../app/snapshot'
import { openServerForm } from './ServerForm'
import { Unreachable } from './Unreachable'
import { Facts, lasted } from './ServerTabs'
import { change, refreshDb, useDbTick, useLoad, Opening } from './shared'
import { addCommand, patternOf, words } from './text'

/**
 * A Redis server (or Valkey, KeyDB, Dragonfly): its keys on the left, the open one's value on the right, a console, and
 * how the server is doing. Keys are read with SCAN, a page at a time, so a server with millions of them isn't held up.
 */
const TONES: Record<string, Tone> = { string: 'blue', hash: 'violet', list: 'green', set: 'amber', zset: 'red', stream: 'accent' }
const NAMES: Record<string, string> = { string: 'String', hash: 'Hash', list: 'List', set: 'Set', zset: 'Sorted set', stream: 'Stream' }
type Run = (commands: (string | number)[][], said: string) => Promise<boolean>

export const expires = (ttl: number) => (ttl < 0 ? 'Never expires' : `Expires in ${lasted(Math.ceil(ttl / 1000))}`)

export function RedisPage({ server }: { server: DbServer }) {
  const { params } = useRoute()
  const tab = params.get('tab'), view = tab === 'console' || tab === 'server' ? tab : 'keys'
  const info = useLoad(`redis-info:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => redis.info(server))
  const count = info.data?.databases ?? 16
  // Without one in the address: db0 if it has keys, else the one with the most. Apps often keep theirs away from db0, which then looks empty.
  const full = Object.entries(info.data?.keys ?? {}).filter(([, n]) => n > 0).map(([i]) => Number(i)).sort((a, b) => a - b)
  const fullest = full.includes(0) ? 0 : full.reduce((a, b) => (info.data!.keys[b] > info.data!.keys[a] ? b : a), full[0] ?? 0)
  const index = params.get('db') === null ? fullest : Number(params.get('db')) || 0
  const sure = params.get('db') !== null || !!info.data
  const run: Run = (commands, said) => change(async () => {
    const wrong = (await redis.run(server, index, commands)).find(r => r && typeof r === 'object' && !Array.isArray(r)) as { error: string } | undefined
    if (wrong) throw new Error(wrong.error)
  }, said)
  const flush = () => openForm({
    title: `Empty database ${index}?`, icon: <Eraser size={16} />, danger: true, submitLabel: 'Delete every key', description: `All ${(info.data?.keys[index] ?? 0).toLocaleString()} keys in it are deleted, for good. Type the server’s name to go on.`,
    fields: [{ key: 'name', label: 'Name of the server', required: true, placeholder: server.name }],
    onSubmit: async ({ name }) => { if (name !== server.name) return 'That isn’t the server’s name.'; if (!(await run([['FLUSHDB']], `Emptied database ${index}`))) return 'It wasn’t emptied.'; setParams({ key: null }) },
  })
  return (
    <Page title={server.name} crumbs={[{ label: 'Caches', href: href('caches') }]}
      meta={<span className="db-meta">Redis · {server.host}:{server.port}{server.readOnly && ' · read-only'}</span>}
      views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'keys' ? null : v })} options={[{ value: 'keys', label: 'Keys' }, { value: 'console', label: 'Console' }, { value: 'server', label: 'Server' }]} />}
      actions={<>
        {view !== 'server' && <Select label="Database" searchable={false} value={String(index)} onChange={v => setParams({ db: v, key: null })}
          options={Array.from({ length: Math.min(count, 64) }, (_, i) => ({ value: String(i), label: `db${i}${info.data?.keys[i] ? ` · ${plural(info.data.keys[i], 'key')}` : ''}` }))} />}
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={info.loading ? 'spin' : undefined} /></IconButton>
        <Button size="s" variant="ghost" icon={<KeyRound size={14} />} onClick={() => openCredentials(server, index ? String(index) : null)}>Credentials</Button>
        <Menu label="Server actions" placement="bottom-end" onPick={(v: string) => { if (v === 'edit') openServerForm({ server }); if (v === 'flush') flush(); if (v === 'disconnect') void change(() => db.disconnect(server), 'Disconnected') }}
          items={[{ value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }, ...(server.readOnly ? [] : ['divider' as const, { value: 'flush', label: `Empty db${index}…`, icon: <Eraser size={14} />, danger: true }])]}
          trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      {info.error ? <Unreachable server={server} title="Can’t connect to this cache" error={info.error.message} loading={info.loading} reload={info.reload} />
        : view === 'console' ? <Console key={index} server={server} index={index} />
          : view === 'server' ? <ServerView server={server} />
            : <Keys key={sure ? index : 'unknown'} server={server} index={index} sure={sure} elsewhere={full.filter(i => i !== index).map(i => [i, info.data!.keys[i]])} run={run} open={params.get('key')} />}
    </Page>
  )
}

/* ── Keys ── */

/** `sure`: which database it is is known. `elsewhere`: the others with keys, and how many. */
function Keys({ server, index, sure, elsewhere, run, open }: { server: DbServer; index: number; sure: boolean; elsewhere: [number, number][]; run: Run; open: string | null }) {
  const idle = useContext(Opening) || !sure
  const [find, setFind] = useState('')
  const [asked, setAsked] = useState('')
  const [type, setType] = useState('')
  const [keys, setKeys] = useState<RedisKey[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: true, error: null })
  const tick = useDbTick(s => s.n)
  const turn = useRef(0)
  useEffect(() => { const timer = setTimeout(() => setAsked(find), 250); return () => clearTimeout(timer) }, [find])
  const read = useCallback(async (from?: string) => {
    const mine = ++turn.current
    setState({ busy: true, error: null })
    try {
      const page = await redis.scan(server, index, { cursor: from, match: patternOf(asked), type: type || undefined })
      if (turn.current !== mine) return
      // SCAN may give a key twice.
      setKeys(was => { const all = new Map((from ? was : []).map(k => [k.key, k])); for (const k of page.keys) all.set(k.key, k); return [...all.values()].sort((a, b) => a.key.localeCompare(b.key)) })
      setCursor(page.cursor === '0' ? null : page.cursor)
      setState({ busy: false, error: null })
    } catch (e) { if (turn.current === mine) setState({ busy: false, error: (e as Error).message }) }
  }, [server, index, asked, type])
  useEffect(() => { if (idle) return; void read(); return () => { turn.current++ } }, [read, tick, idle])
  const waiting = state.busy && !keys.length
  useHoldSnapshot(waiting)

  const add = () => openForm({
    title: 'New key', icon: <Plus size={16} />, submitLabel: 'Add key',
    fields: [{ key: 'key', label: 'Key', required: true, placeholder: 'user:42' }, { key: 'type', label: 'Type', type: 'select', required: true, initial: 'string', options: Object.keys(NAMES).map(value => ({ value, label: NAMES[value] })), half: true }, { key: 'ttl', label: 'Expires after (seconds)', numeric: true, half: true },
      { key: 'field', label: 'First field', required: true, when: v => v.type === 'hash' || v.type === 'stream' }, { key: 'score', label: 'Score', initial: '0', required: true, when: v => v.type === 'zset' }, { key: 'value', label: 'Value', type: 'textarea' }],
    onSubmit: async ({ key, type: t, ttl, field, score, value }) => {
      const [there] = await redis.run(server, index, [['EXISTS', key]])
      if (there) return 'There is already a key with this name.'
      if (!(await run([addCommand(t, key, field || score, value), ...(Number(ttl) > 0 ? [['EXPIRE', key, Number(ttl)]] : [])], `Added ${key}`))) return 'It wasn’t added.'
      setParams({ key })
    },
  })
  useCommands({ 'data.add': !server.readOnly && add, 'data.refresh': refreshDb })
  const removeAll = () => confirmAction(`Delete ${plural(keys.length, 'key')}?`, `The keys listed now are deleted${cursor ? ', not the ones still to be loaded' : ''}. There is no undo.`, 'Delete keys', async () => { if (await run(chunks(keys.map(k => k.key), 500).map(some => ['UNLINK', ...some]), `Deleted ${plural(keys.length, 'key')}`)) setParams({ key: null }) })
  return (
    <div className="dbx-frame"><div className="dbx dbx-keys">
      <Tree label="Keys" head={<>
        <SearchField size="s" value={find} onChange={setFind} placeholder="Name, or user:*" aria-label="Find keys" />
        <div className="db-keys-bar">
          <Select size="s" label="Type" searchable={false} value={type || 'all'} onChange={t => setType(!t || t === 'all' ? '' : t)} options={[{ value: 'all', label: 'Every type' }, ...Object.keys(NAMES).map(value => ({ value, label: NAMES[value] }))]} />
          {!server.readOnly && <IconButton small label="New key" onClick={add}><Plus size={15} /></IconButton>}
          {!server.readOnly && (asked || type) && keys.length > 0 && <IconButton small label="Delete the keys listed" onClick={removeAll}><Trash2 size={14} /></IconButton>}
        </div>
      </>} foot={cursor && <Button size="s" variant="ghost" block loading={state.busy} onClick={() => read(cursor)}>Load more</Button>}>
        {state.error && <p className="dbx-none" role="alert">{state.error}</p>}
        <Ghost quiet on={waiting}>{waiting ? <TreeGhost rows={10} /> : <><ul className="dbx-list">
          {!state.busy && !state.error && !keys.length && <li className="dbx-none">{asked || type ? 'No key matches' : 'No keys yet'}</li>}
          {keys.map(k => (
            <li key={k.key} className="db-key-row"><a className={cx('dbx-item', k.key === open && 'current')} aria-current={k.key === open ? 'page' : undefined} href={href(`caches/${server.id}`, { db: String(index), key: k.key })} title={k.key}>
              <span className={cx('db-key-type', TONES[k.type])} aria-label={NAMES[k.type] ?? k.type}>{(NAMES[k.type] ?? k.type).slice(0, 1)}</span><span className="dbx-name">{k.key}</span>{k.ttl >= 0 && <Clock size={11} className="faint" aria-label={expires(k.ttl)} />}
            </a></li>
          ))}
        </ul><Reveal at={open} /></>}</Ghost>
      </Tree>
      <section className="dbx-main" aria-label="Open key">
        {open ? <KeyView key={open} server={server} index={index} name={open} type={keys.find(k => k.key === open)?.type} run={run} />
          : waiting ? null
          : !keys.length && !asked && !type && !state.error && elsewhere.length ? <EmptyState compact art="tasks" title={`db${index} is empty`} actions={elsewhere.slice(0, 6).map(([i, n]) => <Button key={i} size="s" onClick={() => setParams({ db: String(i), key: null })}>db{i} · {plural(n, 'key')}</Button>)}>The keys of this server are in {elsewhere.length === 1 ? 'another database' : 'other databases'}.</EmptyState>
          : <EmptyState compact art="tasks" title="Choose a key">{keys.length ? 'Its value opens here, to read and to change.' : 'Keys your apps write show up on the left.'}</EmptyState>}
      </section>
    </div></div>
  )
}

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))
const pretty = (v: string) => { try { const o = JSON.parse(v); return o && typeof o === 'object' ? JSON.stringify(o, null, 2) : null } catch { return null } }

const SAMPLE: RedisValue = { type: 'hash', ttl: -1, memory: 1200, encoding: 'listpack', length: 6, items: Array.from({ length: 6 }, (_, i) => ['field' + 'x'.repeat(i % 4), 'the value of a field'.slice(0, 12 + (i % 3) * 4)]) }
const TEXT: RedisValue = { type: 'string', ttl: -1, memory: 1200, encoding: 'embstr', length: 60, text: 'the text of this key\nand its second line' }
function KeyView({ server, index, name, type, run }: { server: DbServer; index: number; name: string; type?: string; run: Run }) {
  const value = useLoad(`redis-key:${server.id}:${index}:${name}`, () => redis.value(server, index, name))
  const [more, setMore] = useState<{ items: [string, string][]; next: RedisValue['next'] } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setMore(null), [value.data])
  const writable = !server.readOnly
  if (value.error) return <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{value.error.message}</span></p>
  const v = value.data ?? (type === 'string' ? TEXT : { ...SAMPLE, type: type && NAMES[type] ? type : 'hash' })
  if (v.type === 'none') return <EmptyState compact art="missing" title="This key is gone">It expired, or was deleted.</EmptyState>
  const items = [...(v.items ?? []), ...(more?.items ?? [])], next = more ? more.next : v.next
  const load = async () => { setBusy(true); try { const page = await redis.value(server, index, name, next!); setMore({ items: [...(more?.items ?? []), ...(page.items ?? [])], next: page.next }) } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } setBusy(false) }
  const act = (what: string) => {
    if (what === 'rename') openForm({ title: 'Rename key', icon: <Pencil size={16} />, submitLabel: 'Rename', fields: [{ key: 'to', label: 'New name', required: true, initial: name }], onSubmit: async ({ to }) => { if (to === name) return; const [ok] = await redis.run(server, index, [['RENAMENX', name, to]]); if (ok !== 1) return typeof ok === 'object' && ok && 'error' in ok ? String(ok.error) : 'There is already a key with this name.'; setParams({ key: to }); refreshDb() } })
    if (what === 'ttl') openForm({ title: 'When it expires', icon: <Clock size={16} />, submitLabel: 'Save', fields: [{ key: 'ttl', label: 'Seconds from now', numeric: true, initial: v.ttl >= 0 ? String(Math.ceil(v.ttl / 1000)) : '', hint: 'Empty: it never expires.' }], onSubmit: async ({ ttl }) => { if (ttl && !(Number(ttl) > 0)) return 'Write a number of seconds above 0.'; if (!(await run([ttl ? ['EXPIRE', name, Number(ttl)] : ['PERSIST', name]], ttl ? 'Set when it expires' : 'It never expires now'))) return 'It wasn’t changed.' } })
    if (what === 'delete') confirmAction(`Delete “${name}”?`, 'The key and its value are deleted, for good.', 'Delete key', async () => { if (await run([['UNLINK', name]], `Deleted ${name}`)) setParams({ key: null }) })
  }
  return (
    <div className="dbx-pane">
      <header className="dbx-head">
        <h2 className="db-key-name" title={name}>{name}</h2>
        <IconButton small label="Copy the name" onClick={() => navigator.clipboard.writeText(name).then(() => useUi.getState().toast({ text: 'Copied the name' }))}><Copy size={13} /></IconButton>
        <span className="page-spacer" />
        {writable && <Menu label={`Actions for ${name}`} placement="bottom-end" onPick={act} items={[{ value: 'ttl', label: 'Set expiry…', icon: <Clock size={14} /> }, { value: 'rename', label: 'Rename…', icon: <Pencil size={14} /> }, 'divider', { value: 'delete', label: 'Delete key…', icon: <Trash2 size={14} />, danger: true }]} trigger={p => <IconButton small label={`Actions for ${name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
      </header>
      <Ghost on={!value.data}><p className="db-key-facts muted"><Pill tone={TONES[v.type]}>{NAMES[v.type] ?? v.type}</Pill><span>{expires(v.ttl)}</span>{v.length !== null && <span>{v.type === 'string' ? fileSize(v.length) : plural(v.length, 'item')}</span>}{v.memory !== null && <span>{fileSize(v.memory)} in memory</span>}{v.encoding && <span>{v.encoding}</span>}</p>
      {v.type === 'string' ? <StringValue key={v.text} value={v} writable={writable} save={text => run([['SET', name, text, ...(v.ttl >= 0 ? ['KEEPTTL'] : [])]], 'Saved the value')} />
        : !NAMES[v.type] ? <p className="muted">DevFlow can’t show a value of type {v.type}. Its module’s commands work in the console.</p>
          : <Items type={v.type} items={items} name={name} writable={writable} run={run} />}
      {next && <Button size="s" variant="ghost" loading={busy} onClick={load}>Load more</Button>}</Ghost>
    </div>
  )
}

function StringValue({ value, writable, save }: { value: RedisValue; writable: boolean; save: (text: string) => Promise<boolean> }) {
  const formatted = pretty(value.text ?? '')
  const [text, setText] = useState(value.text ?? '')
  const [json, setJson] = useState(!!formatted)
  const [busy, setBusy] = useState(false)
  if (value.cut) return <><p className="notice amber"><TriangleAlert size={15} /><span>The first million characters are shown, so it can’t be changed here.</span></p><pre className="db-code">{value.text}</pre></>
  const changed = text !== (value.text ?? '')
  return (
    <div className="db-key-text">
      {formatted && !changed && <Segmented size="s" label="Show as" value={json ? 'json' : 'text'} onChange={v => setJson(v === 'json')} options={[{ value: 'json', label: 'JSON' }, { value: 'text', label: writable ? 'Text, to edit' : 'Text' }]} />}
      {json && formatted && !changed ? <pre className="db-code">{formatted}</pre> : <TextArea aria-label="Value" className="code-edit" rows={14} readOnly={!writable} value={text} spellCheck={false} onChange={e => setText(e.target.value)} />}
      {changed && <div className="db-key-save"><Button variant="ghost" onClick={() => setText(value.text ?? '')}>Undo</Button><Button variant="primary" loading={busy} onClick={async () => { setBusy(true); await save(text); setBusy(false) }}>Save</Button></div>}
    </div>
  )
}

const HEADS: Record<string, [string | null, string]> = { hash: ['Field', 'Value'], list: ['#', 'Value'], set: [null, 'Member'], zset: ['Score', 'Member'], stream: ['ID', 'Fields'] }
/** The items of a hash, list, set, sorted set or stream. A sorted set comes as member, score. */
function Items({ type, items, name, writable, run }: { type: string; items: [string, string][]; name: string; writable: boolean; run: Run }) {
  const [first, second] = HEADS[type]
  const parts = (i: [string, string]) => (type === 'zset' ? { a: i[1], b: i[0] } : { a: i[0], b: i[1] })
  const form = (old?: { a: string; b: string }) => openForm({
    title: old ? 'Change item' : 'Add item', icon: old ? <Pencil size={16} /> : <Plus size={16} />, submitLabel: old ? 'Save' : 'Add',
    fields: [...(type === 'hash' || type === 'stream' ? [{ key: 'a', label: 'Field', required: true, initial: old?.a }] : type === 'zset' ? [{ key: 'a', label: 'Score', required: true, initial: old?.a ?? '0' }] : []), { key: 'b', label: second === 'Fields' ? 'Value' : second, type: 'textarea' as const, initial: old?.b }],
    onSubmit: async ({ a = '', b }) => {
      const commands: (string | number)[][] = old && type === 'list' ? [['LSET', name, old.a, b]] : [
        // A new field or member takes the old one's place.
        ...(old && type === 'hash' && a !== old.a ? [['HDEL', name, old.a]] : old && type === 'set' && b !== old.b ? [['SREM', name, old.b]] : old && type === 'zset' && b !== old.b ? [['ZREM', name, old.b]] : []), addCommand(type, name, a, b)]
      // Added before the old one goes, so a key never ends up empty (which would delete it and its expiry).
      if (!(await run(commands.reverse(), old ? 'Saved the item' : 'Added the item'))) return 'It wasn’t saved.'
    },
  })
  const remove = (p: { a: string; b: string }) => run(type === 'hash' ? [['HDEL', name, p.a]] : type === 'set' ? [['SREM', name, p.b]] : type === 'zset' ? [['ZREM', name, p.b]] : type === 'stream' ? [['XDEL', name, p.a]]
    // A list deletes by value: this one is marked first, so its twins stay.
    : [['LSET', name, p.a, GONE], ['LREM', name, 1, GONE]], 'Deleted the item')
  return (
    <>
      {writable && <div className="db-rows-bar"><span className="page-spacer" /><Button size="s" icon={<Plus size={13} />} onClick={() => form()}>Add item</Button></div>}
      <div className="db-grid-wrap"><table className="db-table db-items">
        <thead><tr>{first && <th>{first}</th>}<th>{second}</th>{writable && <th><span className="sr-only">Actions</span></th>}</tr></thead>
        <tbody>{items.map((i, n) => { const p = parts(i); return (
          <tr key={`${n}:${i[0]}`}>{first && <td className="mono">{p.a}</td>}<td className="mono db-wrap">{p.b || <span className="db-empty">empty</span>}</td>
            {writable && <td className="db-struct-do">{type !== 'stream' && <IconButton small label={`Change ${p.a || p.b}`} onClick={() => form(p)}><Pencil size={13} /></IconButton>}<IconButton small label={`Delete ${p.a || p.b}`} onClick={() => confirmAction('Delete this item?', items.length === 1 ? 'It is the last one, so the key goes with it.' : 'It is deleted from the key, for good.', 'Delete', () => remove(p))}><X size={14} /></IconButton></td>}</tr>
        ) })}</tbody>
      </table></div>
    </>
  )
}
const GONE = '__devflow_deleted__'

/* ── Console ── */

const reply = (r: RedisReply, pad = ''): string => (r === null ? '(nil)' : typeof r === 'number' ? `(integer) ${r}` : typeof r === 'string' ? r : Array.isArray(r) ? (r.length ? r.map((x, i) => `${i ? pad : ''}${i + 1}) ${reply(x, `${pad}   `)}`).join('\n') : '(empty)') : `(error) ${r.error}`)
const RISKY = /^(flushall|flushdb|shutdown|swapdb|debug|failover|replicaof|slaveof)$/i

function Console({ server, index }: { server: DbServer; index: number }) {
  const [lines, setLines] = useState<{ command: string; answer: string; bad: boolean }[]>([])
  const [text, setText] = useState('')
  const past = useRef<string[]>([]), at = useRef(0), box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [lines])
  const send = async (command: string) => {
    let answer: string, bad = false
    try { const [r] = await redis.run(server, index, [words(command)]); answer = reply(r); bad = !!r && typeof r === 'object' && !Array.isArray(r) } catch (e) { answer = (e as Error).message; bad = true }
    setLines(l => [...l, { command, answer: answer.length > 200_000 ? `${answer.slice(0, 200_000)}\n…` : answer, bad }].slice(-200))
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const command = text.trim()
    if (!command) return
    past.current.push(command)
    at.current = past.current.length
    setText('')
    if (/^clear$/i.test(command)) return setLines([])
    if (RISKY.test(words(command)[0])) confirmAction(`Run ${words(command)[0].toUpperCase()}?`, `“${command}” can delete data or stop ${server.name}.`, 'Run', () => send(command))
    else void send(command)
  }
  return (
    <div className="db-console">
      <div className="db-console-out" ref={box} role="log" aria-label="Replies" tabIndex={0}>
        {!lines.length && <p className="faint">Any Redis command, like GET user:42 or TTL session:1. ↑ brings back the last one, clear empties this.</p>}
        {lines.map((l, i) => <div key={i}><b>{l.command}</b><pre className={l.bad ? 'bad' : undefined}>{l.answer}</pre></div>)}
      </div>
      <form onSubmit={submit}><Input autoFocus aria-label="Command" className="mono-text" spellCheck={false} autoComplete="off" value={text} placeholder={`db${index}>`} onChange={e => setText(e.target.value)}
        onKeyDown={e => { const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (!step || !past.current.length) return; e.preventDefault(); at.current = Math.max(0, Math.min(past.current.length, at.current + step)); setText(past.current[at.current] ?? '') }} /><Button type="submit">Run</Button></form>
    </div>
  )
}

/* ── The server ── */

function ServerView({ server }: { server: DbServer }) {
  const info = useLoad(`redis-status:${server.id}`, () => redis.info(server))
  const [find, setFind] = useState('')
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') info.reload() }, 5000); return () => clearInterval(timer) }, [info.reload])
  const all: Record<string, string> = info.data ? Object.assign({}, ...Object.values(info.data.sections)) : Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`a_setting_${'x'.repeat(i % 7)}_${i}`, 'value']))
  const hits = Number(all.keyspace_hits), misses = Number(all.keyspace_misses), looked = find.trim().toLowerCase()
  return (
    <div className="db-structure">
      <Facts waiting={!info.data} items={[['Memory', all.used_memory ? fileSize(Number(all.used_memory)) : '—', Number(all.maxmemory) ? `of ${fileSize(Number(all.maxmemory))}` : 'no limit set'], ['Commands a second', all.instantaneous_ops_per_sec ?? '—'], ['Clients', all.connected_clients ?? '—'], ['Found when asked', hits + misses ? `${Math.round((hits / (hits + misses)) * 100)}%` : '—', 'of the keys read'], ['Running for', all.uptime_in_seconds ? lasted(Number(all.uptime_in_seconds)) : '—', `version ${all.valkey_version ?? all.redis_version ?? '?'}`]]} />
      <section aria-labelledby="db-slow"><header><h3 id="db-slow" className="label">Slowest commands lately</h3></header>
        <Ghost quiet on={!info.data}>{!info.data?.slow.length ? <p className="db-none">None: every command was quick.</p> : <div className="db-grid-wrap"><table className="db-table"><thead><tr><th>When</th><th className="end">Took</th><th>Command</th></tr></thead><tbody>{info.data.slow.map(s => <tr key={s.id}><td>{new Date(s.at * 1000).toLocaleString()}</td><td className="num">{(s.us / 1000).toLocaleString()} ms</td><td className="mono"><span className="fade-end">{s.command}</span></td></tr>)}</tbody></table></div>}</Ghost>
      </section>
      <section aria-labelledby="db-info"><header><h3 id="db-info" className="label">Everything it says</h3><SearchField size="s" value={find} onChange={setFind} placeholder="Find…" aria-label="Find a fact" /></header>
        <Ghost quiet on={!info.data}><div className="db-grid-wrap db-settings"><table className="db-table"><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody>{Object.entries(all).filter(([k]) => !looked || k.includes(looked)).map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td className="mono"><span className="fade-end">{v}</span></td></tr>)}</tbody></table></div></Ghost>
      </section>
    </div>
  )
}
