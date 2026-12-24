import React, { useMemo, useRef, useState } from 'react'
import { Archive, ChevronRight, Copy, Download, FolderInput, FolderPlus, Globe, KeyRound, Link2, Lock, MoreHorizontal, Pencil, Plus, RefreshCw, Scale, Trash2, Unplug, Upload, X } from 'lucide-react'
import { base64, db, s3, type DbServer, type S3Object } from '../../core/databases/client'
import { endpoint } from '../../core/databases/url'
import { Bundle, safeName } from '../../core/export/bundle'
import { base64ToBytes } from '../../core/github/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, navigate, setParams, useRoute } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { dropped } from '../../app/dropped'
import { Thumb, type Picture } from '../../app/Thumb'
import { MAX_PICTURE, isPicture, pictureType } from '../../core/media/thumb'
import { downloadFiles } from '../../app/downloads'
import { ago, fileSize, plural } from '../../app/format'
import { Button, DataTable, Ghost, IconButton, Menu, SearchField, WindowPanel, cx, openWindow, type TableColumn } from '../../ui'
import { typeOfFile } from '../../core/docs/fileKinds'
import { FileContents, FileShape, MediaFile } from '../docs/DocView'
import { openCredentials } from './Credentials'
import { FOLDER, kindByName, kindOfFile } from './fileKind'
import { Pane, PaneHead, Tree, TreeGhost } from './Pane'
import { openServerForm } from './ServerForm'
import { Unreachable } from './Unreachable'
import { change, refreshDb, useLoad } from './shared'

/** S3 storage: buckets on the left, a bucket's folders and files on the right. Files go up in parts of 8 MB through the helper. */

const PART = 8 * 1024 * 1024
const nameOf = (key: string) => key.replace(/\/$/, '').split('/').pop()!
const tell = (text: string, tone?: 'error') => useUi.getState().toast({ text, tone })
const copyText = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => tell(`Copied ${what}`), () => tell('It couldn’t be copied', 'error'))

export function StoragePage({ server }: { server: DbServer }) {
  const { params } = useRoute()
  const bucket = params.get('bucket'), prefix = params.get('prefix') ?? ''
  const buckets = useLoad(`buckets:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => s3.buckets(server))
  const [find, setFind] = useState('')
  const writable = !server.readOnly
  const link = (b: string) => href(`storage/${server.id}`, { bucket: b })
  const go = (b: string | null) => navigate(`storage/${server.id}`, { bucket: b })
  const create = () => openForm({
    title: 'New bucket', icon: <Archive size={16} />, submitLabel: 'Create bucket', fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'my-app-uploads', hint: '3 to 63 small letters, numbers and dashes.' }],
    onSubmit: async ({ name }) => { if (!/^[a-z\d][a-z\d.-]{1,61}[a-z\d]$/.test(name)) return 'Use 3 to 63 small letters, numbers and dashes, starting and ending with a letter or number.'; if (!(await change(() => s3.createBucket(server, name), `Created ${name}`))) return 'It wasn’t created.'; go(name) },
  })
  useCommands({ 'data.database': writable && !server.bucket && create, 'data.refresh': refreshDb })
  const drop = (name: string) => openForm({
    title: `Delete “${name}”?`, icon: <Trash2 size={16} />, danger: true, submitLabel: 'Delete bucket', description: 'The bucket and every file in it are deleted, for good. There is no undo. Type its name to go on.', fields: [{ key: 'name', label: 'Name of the bucket', required: true, placeholder: name }],
    onSubmit: async v => { if (v.name !== name) return 'That isn’t the bucket’s name.'; if (!(await change(() => s3.deleteBucket(server, name, { empty: true }), `Deleted ${name}`))) return 'It wasn’t deleted.'; go(null) },
  })
  const shown = buckets.data?.filter(b => b.name.includes(find.trim().toLowerCase()))
  const columns = useMemo<TableColumn<{ name: string; createdAt: string | null }>[]>(() => [
    { id: 'name', header: 'Bucket', hideable: false, card: 'title', sortValue: b => b.name, cell: b => <a className="cell-open" href={link(b.name)}><Archive size={15} className="faint" /><span>{b.name}</span></a> },
    { id: 'created', header: 'Created', width: '9rem', card: 'meta', sortValue: b => b.createdAt, cell: b => <span className="muted">{b.createdAt ? ago(b.createdAt) : '—'}</span> },
  ], [server.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const button = writable && !server.bucket && <Button size="s" icon={<Plus size={13} />} onClick={create}>New bucket</Button>
  return (
    <Page title={server.name} crumbs={[{ label: 'Object storage', href: href('storage') }]} meta={<span className="db-meta">{endpoint(server)}{server.readOnly && ' · read-only'}</span>}
      actions={<>
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={buckets.loading ? 'spin' : undefined} /></IconButton>
        <Button size="s" variant="ghost" icon={<KeyRound size={14} />} onClick={() => openCredentials(server, bucket)}>Credentials</Button>
        <Menu label="Server actions" placement="bottom-end" onPick={(v: string) => { if (v === 'edit') openServerForm({ server }); if (v === 'disconnect') void change(() => db.disconnect(server), 'Disconnected') }}
          items={[{ value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }]} trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      <div className="dbx-frame"><div className="dbx">
        <Tree label="Buckets" head={<SearchField size="s" value={find} onChange={setFind} placeholder="Find a bucket…" aria-label="Find a bucket" />}>
          <Ghost quiet on={!buckets.data && !buckets.error}>{!buckets.data && !buckets.error ? <TreeGhost rows={3} /> : <ul className="dbx-list">
            {shown && !shown.length && <li className="dbx-none">{find ? 'No bucket matches' : 'No buckets'}</li>}
            {shown?.map(b => <li key={b.name}><a className={cx('dbx-item', b.name === bucket && 'current')} aria-current={b.name === bucket ? 'page' : undefined} href={link(b.name)}><Archive size={14} aria-hidden="true" /><span className="dbx-name">{b.name}</span></a></li>)}
          </ul>}</Ghost>
        </Tree>
        <section className="dbx-main" aria-label="Open bucket"><Pane>
          {buckets.error ? <Unreachable server={server} title="Can’t open this storage" error={buckets.error.message} loading={buckets.loading} reload={buckets.reload} />
            : bucket ? <Bucket key={bucket} server={server} bucket={bucket} prefix={prefix} drop={() => drop(bucket)} />
              : <><PaneHead icon={<Archive size={16} />} title="Buckets" />
                <DataTable label="Buckets" noun={['bucket', 'buckets']} data={buckets.data ?? []} loading={buckets.loading && !buckets.data} columns={columns} getRowId={b => b.name} onRowOpen={b => go(b.name)} searchPlaceholder="Find a bucket…" persistKey="db-buckets" cards={false} defaultState={{ pageSize: 50 }} actions={button}
                  rowActions={writable ? b => <Menu label={`Actions for ${b.name}`} placement="bottom-end" onPick={() => drop(b.name)} items={[{ value: 'drop', label: 'Delete bucket…', icon: <Trash2 size={14} />, danger: true }]} trigger={p => <IconButton small label={`Actions for ${b.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} /> : undefined}
                  empty={{ art: 'repo', title: 'No buckets yet', body: 'A bucket holds files, like a drive. Make the first one.', action: writable && !server.bucket && <Button variant="primary" icon={<Plus size={14} />} onClick={create}>New bucket</Button> }} /></>}
        </Pane></section>
      </div></div>
    </Page>
  )
}

/* ── A bucket ── */

type Entry = { key: string; folder: boolean; size: number | null; modifiedAt: string | null; etag?: string }
interface Going { id: number; name: string; done: number; size: number; stop: () => void }

function Bucket({ server, bucket, prefix, drop }: { server: DbServer; bucket: string; prefix: string; drop: () => void }) {
  const writable = !server.readOnly
  const [search, setSearch] = useState('')
  const list = useLoad(`objects:${server.id}:${bucket}:${prefix}:${search}`, () => s3.list(server, bucket, { prefix, search: search || undefined }))
  const access = useLoad(`access:${server.id}:${bucket}`, () => s3.access(server, bucket))
  const [rest, setRest] = useState<{ of: unknown; folders: string[]; objects: S3Object[]; next: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [going, setGoing] = useState<Going[]>([])
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const extra = rest && rest.of === list.data ? rest : null
  const next = extra ? extra.next : list.data?.next
  const entries = useMemo<Entry[]>(() => [...(list.data?.folders ?? []), ...(extra?.folders ?? [])].map(key => ({ key, folder: true, size: null, modifiedAt: null } as Entry)).concat([...(list.data?.objects ?? []), ...(extra?.objects ?? [])].map(o => ({ key: o.key, folder: false, size: o.size, modifiedAt: o.modifiedAt, etag: o.etag }))), [list.data, extra])
  // Only files whose names don't say what they are cost a request.
  const unnamed = useMemo(() => entries.filter(e => !e.folder && !kindByName(e.key)).slice(0, 200).map(e => e.key), [entries])
  const types = useLoad(unnamed.length ? `types:${server.id}:${bucket}:${unnamed.join('\n')}` : null, () => s3.types(server, bucket, { keys: unnamed })).data?.types
  const kind = (e: Entry) => (e.folder ? FOLDER : kindOfFile(e.key, types?.[e.key]))
  const more = async () => {
    setBusy(true)
    try { const page = await s3.list(server, bucket, { prefix, search: search || undefined, token: next }); setRest({ of: list.data, folders: [...(extra?.folders ?? []), ...page.folders], objects: [...(extra?.objects ?? []), ...page.objects], next: page.next }) } catch (e) { tell((e as Error).message, 'error') }
    setBusy(false)
  }
  const enter = (to: string) => { setSearch(''); setParams({ prefix: to || null }) }

  const upload = async (files: { file: File; path: string }[]) => {
    if (!files.length) return
    const taken = new Set(entries.map(e => e.key)), clash = files.filter(f => taken.has(prefix + f.path))
    const send = async () => {
      let sent = 0
      // Two at a time: each is held in memory a part at a time on its way through the helper.
      const queue = [...files]
      await Promise.all([0, 1].map(async () => { for (let f = queue.shift(); f; f = queue.shift()) if (await put(f.file, prefix + f.path)) sent++ }))
      if (sent) { tell(`Uploaded ${sent === 1 && files.length === 1 ? files[0].file.name : plural(sent, 'file')}`); refreshDb() }
    }
    if (clash.length) confirmAction(`Replace ${clash.length === 1 ? `“${clash[0].path}”` : plural(clash.length, 'file')}?`, 'There is already a file with this name here. The new one takes its place.', 'Replace', () => { void send() })
    else void send()
  }
  const put = async (file: File, key: string) => {
    const id = Math.random()
    let stopped = false
    const step = (done: number) => setGoing(g => g.map(x => (x.id === id ? { ...x, done } : x)))
    setGoing(g => [...g, { id, name: nameOf(key), done: 0, size: file.size, stop: () => { stopped = true } }])
    let uploadId = ''
    try {
      if (file.size <= PART) await s3.put(server, bucket, { key, type: file.type, data: await base64(file) })
      else {
        uploadId = (await s3.uploadStart(server, bucket, { key, type: file.type })).upload
        const etags: string[] = []
        // S3 takes at most 10,000 parts.
        const size = Math.max(PART, Math.ceil(file.size / 9000))
        for (let at = 0; at < file.size; at += size) {
          if (stopped) throw new Error('stopped')
          etags.push((await s3.uploadPart(server, bucket, { key, upload: uploadId, part: etags.length + 1, data: await base64(file.slice(at, at + size)) })).etag)
          step(Math.min(file.size, at + size))
        }
        await s3.uploadEnd(server, bucket, { key, upload: uploadId, etags })
      }
      return true
    } catch (e) {
      if (uploadId) await s3.uploadStop(server, bucket, { key, upload: uploadId }).catch(() => {})
      if (!stopped) tell(`${file.name}: ${(e as Error).message}`, 'error')
      return false
    } finally { setGoing(g => g.filter(x => x.id !== id)) }
  }

  const act = (what: string, e: Entry) => {
    const name = nameOf(e.key), end = e.folder ? '/' : ''
    if (what === 'open') { if (e.folder) enter(e.key); else openObject(server, bucket, e.key, types?.[e.key]) }
    if (what === 'download') void save([e])
    if (what === 'share') share(server, bucket, e.key)
    if (what === 'usage') void s3.usage(server, bucket, { prefix: e.key }).then(u => tell(`${name}: ${fileSize(u.size)} in ${u.more ? 'over ' : ''}${plural(u.objects, 'file')}`), x => tell(x.message, 'error'))
    if (what === 'rename') openForm({ title: `Rename ${name}`, icon: <Pencil size={16} />, submitLabel: 'Rename', description: e.folder ? 'S3 has no folders to rename: every file in it is copied to the new name, then the old ones are deleted.' : undefined, fields: [{ key: 'to', label: 'New name', required: true, initial: name }], onSubmit: ({ to }) => moveTo(e.key, prefix + to.replace(/^\/+|\/+$/g, '') + end, true, `Renamed to ${to}`) })
    if (what === 'move' || what === 'copy') openForm({ title: `${what === 'move' ? 'Move' : 'Copy'} ${name}`, icon: what === 'move' ? <FolderInput size={16} /> : <Copy size={16} />, submitLabel: what === 'move' ? 'Move' : 'Copy', fields: [{ key: 'to', label: 'New path', required: true, initial: e.key.replace(/\/$/, ''), hint: `In ${bucket}. Folders are made as needed.` }], onSubmit: ({ to }) => moveTo(e.key, to.replace(/^\/+|\/+$/g, '') + end, what === 'move', `${what === 'move' ? 'Moved' : 'Copied'} ${name}`) })
    if (what === 'delete') remove([e])
  }
  /** One file goes straight to the browser, whatever its size; more, and folders, become a .zip. */
  const save = (some: Entry[]) => (some.length === 1 && !some[0].folder ? openLink(server, bucket, some[0].key, true).then(() => true) : saveObjects(server, bucket, some))
  const moveTo = async (from: string, to: string, move: boolean, said: string) => {
    if (from === to) return 'Choose another name.'
    if (entries.some(e => e.key === to)) return 'There is already something with this name.'
    try { await s3.copy(server, bucket, { from, to, move }) } catch (e) { return (e as Error).message }
    tell(said)
    refreshDb()
  }
  const remove = (some: Entry[], clear?: () => void) => confirmAction(some.length === 1 ? `Delete “${nameOf(some[0].key)}”?` : `Delete ${plural(some.length, 'item')}?`, `${some.some(e => e.folder) ? 'Folders go with everything in them. ' : ''}They are deleted from the bucket, for good.`, 'Delete', async () => { if (await change(() => s3.remove(server, bucket, { keys: some.map(e => e.key) }), some.length === 1 ? `Deleted ${nameOf(some[0].key)}` : `Deleted ${plural(some.length, 'item')}`)) clear?.() })
  const newFolder = () => openForm({ title: 'New folder', icon: <FolderPlus size={16} />, submitLabel: 'Create folder', fields: [{ key: 'name', label: 'Name', required: true }], onSubmit: async ({ name }) => { const key = `${prefix}${name.replace(/^\/+|\/+$/g, '')}/`; if (!(await change(() => s3.put(server, bucket, { key, data: '' }), `Created ${name}`))) return 'It wasn’t created.' } })
  useCommands({ 'data.folder': writable && newFolder, 'data.upload': writable && (() => picker.current?.click()) })
  const setAccess = (open: boolean) => {
    const go = () => change(() => s3.access(server, bucket, { open }), open ? 'Anyone can read this bucket now' : 'This bucket is private now')
    const own = access.data?.custom ? ' The bucket has a policy of its own, which this replaces.' : ''
    if (open || own) confirmAction(open ? `Let anyone read ${bucket}?` : `Make ${bucket} private?`, (open ? 'Anyone who knows a file’s address can open it, without a key.' : 'Files open only with a key or a share link.') + own, open ? 'Make public' : 'Make private', go)
    else void go()
  }

  const columns = useMemo<TableColumn<Entry>[]>(() => [
    { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: e => `${e.folder ? 0 : 1}${nameOf(e.key).toLowerCase()}`, searchValue: e => nameOf(e.key), cell: e => { const { icon: Icon, tone } = kind(e); return <button type="button" className="cell-open db-object-name" onClick={x => { x.stopPropagation(); act('open', e) }}><Thumb picture={e.folder ? null : pictureOf(server, bucket, e, types?.[e.key])} icon={<Icon size={16} className={cx('db-file', tone)} />} /><span>{nameOf(e.key)}</span></button> } },
    { id: 'type', header: 'Type', width: '10rem', card: 'meta', sortValue: e => kind(e).label, cell: e => <span className="muted">{kind(e).label}</span> },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: e => e.size, cell: e => (e.size === null ? <span className="faint">—</span> : fileSize(e.size)) },
    { id: 'modified', header: 'Changed', width: '9rem', card: 'meta', sortValue: e => e.modifiedAt, cell: e => (e.modifiedAt ? <span className="muted" title={new Date(e.modifiedAt).toLocaleString()}>{ago(e.modifiedAt)}</span> : <span className="faint">—</span>) },
  ], [entries, types]) // eslint-disable-line react-hooks/exhaustive-deps
  const parts = prefix.split('/').filter(Boolean)
  return (
    <Pane className={cx('db-drop', over && 'over')}
      onDragOver={e => { if (writable && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={e => { if (!writable || !e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void dropped(e.dataTransfer).then(upload) }}>
      <PaneHead icon={<Archive size={16} />} title={bucket} sub={access.data && <span className="db-access">{access.data.open ? <><Globe size={12} />Anyone can read</> : <><Lock size={12} />Private</>}</span>}
        actions={<>
          {writable && <Button size="s" variant="ghost" icon={<FolderPlus size={14} />} onClick={newFolder}>New folder</Button>}
          {writable && <Button size="s" variant="primary" icon={<Upload size={14} />} onClick={() => picker.current?.click()}>Upload</Button>}
          <Menu label={`Actions for ${bucket}`} placement="bottom-end" onPick={(v: string) => { if (v === 'usage') act('usage', { key: prefix, folder: true, size: null, modifiedAt: null }); if (v === 'open' || v === 'close') setAccess(v === 'open'); if (v === 'drop') drop() }}
            items={[{ value: 'usage', label: prefix ? 'Measure this folder' : 'Measure the bucket', icon: <Scale size={14} /> }, ...(writable ? [...(access.data ? [access.data.open ? { value: 'close', label: 'Make private…', icon: <Lock size={14} /> } : { value: 'open', label: 'Let anyone read…', icon: <Globe size={14} /> }] : []), 'divider' as const, { value: 'drop', label: 'Delete bucket…', icon: <Trash2 size={14} />, danger: true }] : [])]}
            trigger={p => <IconButton small label={`Actions for ${bucket}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
        </>} />
      <input ref={picker} type="file" multiple hidden onChange={e => { void upload([...(e.target.files ?? [])].map(file => ({ file, path: file.name }))); e.target.value = '' }} />
      {parts.length > 0 && <nav className="db-crumbs" aria-label="Folder"><button type="button" onClick={() => enter('')}>{bucket}</button>{parts.map((p, i) => <React.Fragment key={i}><ChevronRight size={13} aria-hidden="true" />{i === parts.length - 1 ? <span aria-current="page">{p}</span> : <button type="button" onClick={() => enter(`${parts.slice(0, i + 1).join('/')}/`)}>{p}</button>}</React.Fragment>)}</nav>}
      {going.length > 0 && <ul className="db-uploads" aria-label="Uploads">{going.map(g => <li key={g.id}><Upload size={13} aria-hidden="true" /><span className="dbx-name">{g.name}</span><progress max={g.size || 1} value={g.size <= PART ? undefined : g.done} aria-label={`Uploading ${g.name}`} /><span className="faint">{fileSize(g.size)}</span>{g.size > PART && <IconButton small label={`Stop uploading ${g.name}`} onClick={g.stop}><X size={13} /></IconButton>}</li>)}</ul>}
      {search && <p className="db-rows-count">Names that start with “{search}” <Button size="s" variant="ghost" onClick={() => setSearch('')}>Show all</Button></p>}
      <DataTable label={`Files in ${prefix || bucket}`} noun={['item', 'items']} data={entries} loading={list.loading && !list.data} error={list.error?.message} columns={columns} getRowId={e => e.key} onRowOpen={e => act('open', e)}
        searchPlaceholder={next ? 'Find in what is loaded…' : 'Find here…'} persistKey="db-objects" cards={false} defaultState={{ pageSize: 50 }} pageKey={prefix}
        downloadAll={() => void saveObjects(server, bucket, [], { name: nameOf(prefix) || bucket, prefix, search: search || undefined })}
        bulkActions={() => [{ id: 'download', label: 'Download', icon: <Download size={14} />, run: async (some, clear) => { if (await save(some)) clear() } }, ...(writable ? [{ id: 'delete', label: 'Delete', icon: <Trash2 size={14} />, danger: true, run: (some: Entry[], clear: () => void) => remove(some, clear) }] : [])]}
        rowActions={e => <Menu label={`Actions for ${nameOf(e.key)}`} placement="bottom-end" onPick={(v: string) => act(v, e)}
          items={[...(e.folder ? [{ value: 'download', label: 'Download', icon: <Download size={14} /> }, { value: 'usage', label: 'Measure', icon: <Scale size={14} /> }] : [{ value: 'download', label: 'Download', icon: <Download size={14} /> }, { value: 'share', label: 'Share link…', icon: <Link2 size={14} /> }]),
            ...(writable ? ['divider' as const, { value: 'rename', label: 'Rename…', icon: <Pencil size={14} /> }, { value: 'move', label: 'Move…', icon: <FolderInput size={14} /> }, { value: 'copy', label: 'Copy…', icon: <Copy size={14} /> }, 'divider' as const, { value: 'delete', label: 'Delete…', icon: <Trash2 size={14} />, danger: true }] : [])]}
          trigger={p => <IconButton small label={`Actions for ${nameOf(e.key)}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
        empty={{ art: 'repo', title: prefix ? 'This folder is empty' : 'This bucket is empty', body: writable ? 'Drop files here, or choose them.' : 'Files your apps store show up here.', action: writable && <Button variant="primary" icon={<Upload size={14} />} onClick={() => picker.current?.click()}>Upload</Button> }} />
      {next && <div className="db-rows-bar"><Button size="s" variant="ghost" loading={busy} onClick={more}>Load more</Button><Button size="s" variant="ghost" onClick={() => openForm({ title: 'Find in the bucket', submitLabel: 'Find', fields: [{ key: 'q', label: 'Name starts with', required: true }], onSubmit: ({ q }) => setSearch(q) })}>Find by first letters…</Button></div>}
    </Pane>
  )
}

/** Each file of a .zip is read through the helper, which gives at most this much of one. */
const MAX_ZIPPED = 50 * 1024 * 1024
const saveObjects = (server: DbServer, bucket: string, some: Entry[], all?: { name: string; prefix: string; search?: string }) => downloadFiles(all?.name ?? (some.length === 1 ? nameOf(some[0].key) : bucket), async signal => {
  const out = new Bundle()
  const add = (dir: string, key: string, size: number | null) => out.add(dir, safeName(nameOf(key)), async () => {
    if (size !== null && size > MAX_ZIPPED) throw new Error(`It is ${fileSize(size)}, too big for a .zip here. Download it by itself.`)
    return base64ToBytes((await s3.read(server, bucket, { key, max: MAX_ZIPPED })).data)
  }, undefined, size !== null && size <= MAX_ZIPPED ? size : 0)
  const walk = async (dir: string, prefix: string, search?: string): Promise<void> => {
    let token: string | null = null
    do {
      signal.throwIfAborted()
      const page: { folders: string[]; objects: S3Object[]; next: string | null } = await s3.list(server, bucket, { prefix, search, token })
      for (const o of page.objects) add(dir, o.key, o.size)
      for (const f of page.folders) await walk(out.folder(dir, nameOf(f)), f)
      token = page.next
    } while (token)
  }
  if (all) await walk('', all.prefix, all.search)
  for (const e of some) if (e.folder) await walk(out.folder('', nameOf(e.key)), e.key); else add('', e.key, e.size)
  return out.files
}, { zip: true })

/** The browser fetches the file itself with a signed link, so its size doesn't matter. */
async function openLink(server: DbServer, bucket: string, key: string, save: boolean) {
  try { const { url } = await s3.link(server, bucket, { key, expires: 600, download: save }); window.open(url, '_blank', 'noopener') } catch (e) { tell((e as Error).message, 'error') }
}
const share = (server: DbServer, bucket: string, key: string) => openForm({
  title: 'Share link', icon: <Link2 size={16} />, submitLabel: 'Copy link', description: `Whoever has the link can open ${nameOf(key)} until it expires, without a key.${/^(127\.|localhost|172\.|192\.168\.|10\.)/.test(server.host) ? ' This storage is on your computer or network, so the link works only there.' : ''}`,
  fields: [{ key: 'expires', label: 'Works for', type: 'select', required: true, initial: '86400', options: [{ value: '3600', label: 'An hour' }, { value: '86400', label: 'A day' }, { value: '604800', label: 'A week, the longest there is' }] }],
  onSubmit: async ({ expires }) => { try { await copyText((await s3.link(server, bucket, { key, expires: Number(expires) })).url, 'the link') } catch (e) { return (e as Error).message } },
})

/** The picture a file holds, for its row. */
const pictureOf = (server: DbServer, bucket: string, { key, size, etag, modifiedAt }: Entry, found?: string | null): Picture | null => !isPicture(key, found) || !size || size > MAX_PICTURE ? null
  : { id: `s3:${server.id}:${bucket}:${key}:${etag || modifiedAt}`, read: async () => new Blob([Uint8Array.from(atob((await s3.read(server, bucket, { key, max: MAX_PICTURE })).data), c => c.charCodeAt(0))], { type: pictureType(key, found) }) }

/** `found`: what the file turned out to be, when neither its name nor its upload said. */
const openObject = (server: DbServer, bucket: string, key: string, found?: string | null) => { const { icon: Icon } = kindOfFile(key, found); openWindow(() => <ObjectView {...{ server, bucket, object: key, found }} />, { id: `s3:${server.id}:${bucket}:${key}`, icon: <Icon size={16} /> }) }
/** Shown whole up to this size. Of what is bigger, sounds and videos are read as they play, and of the rest the beginning. */
const WHOLE = 50 * 1024 * 1024, TEXT_WHOLE = 5_000_000, BEGINNING = 500_000
const NEEDS_ALL = /^(image|font)\/|pdf|officedocument|zip/
function ObjectView({ server, bucket, object: key, found }: { server: DbServer; bucket: string; object: string; found?: string | null }) {
  const id = `${server.id}:${bucket}:${key}`, name = nameOf(key)
  const head = useLoad(`head:${id}`, () => s3.head(server, bucket, { key })), h = head.data
  const mime = h ? typeOfFile(name, /octet-stream/.test(h.type ?? '') && found ? found : h.type, new Uint8Array()) : ''
  const plays = /^(audio|video)\//.test(mime), part = !!h && !plays && h.size > (NEEDS_ALL.test(mime) ? WHOLE : TEXT_WHOLE)
  const body = useLoad(h ? `body:${id}:${h.etag}` : null, async (): Promise<{ data?: string; src?: string }> => {
    if (plays && h!.size > MAX_PICTURE) return { src: (await s3.link(server, bucket, { key, expires: 21_600 })).url }
    return { data: (await s3.read(server, bucket, part ? { key, first: BEGINNING } : { key, max: WHOLE })).data }
  }, { keep: false })
  const save = () => openLink(server, bucket, key, true)
  return (
    <WindowPanel label={name} width={880} header={<><strong className="db-object-title">{name}</strong><IconButton small label="Share link" onClick={() => share(server, bucket, key)}><Link2 size={14} /></IconButton><IconButton small label="Download" onClick={save}><Download size={14} /></IconButton></>}>
      <div className="db-object">
        {head.error || body.error ? <p className="notice red" role="alert"><span>{(head.error ?? body.error)!.message}</span></p>
          : body.data?.src ? <MediaFile src={body.data.src} name={name} mime={mime} title={name} onDownload={save} />
            : body.data ? <FileContents data={body.data.data!} name={name} mime={mime} title={name} size={part ? h!.size : undefined} onDownload={save} />
              : <Ghost>{h ? <FileShape name={name} mime={mime} /> : <div className="db-block small" />}</Ghost>}
        {h && <dl className="db-cred-parts">{([['Path', key], ['Size', fileSize(h.size)], ['Type', `${kindOfFile(key, mime).label}${h.type ? ` (${h.type})` : ''}`], ['Changed', h.modifiedAt && new Date(h.modifiedAt).toLocaleString()], ['ETag', h.etag], ['Cache', h.cache], ['Version', h.version], ...Object.entries(h.meta)] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </div>
    </WindowPanel>
  )
}
