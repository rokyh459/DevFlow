import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Download, FolderKanban, Image, MapPin, Plus, Trash2, Upload, Video } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { base64ToBytes } from '../../core/github/client'
import { isLive } from '../../core/model/plan'
import type { Doc } from '../../core/model/schemas'
import { act, actMany, copyLocation, placeHref, useProjects } from '../../app/hooks'
import { downloadPhotos } from '../../app/downloads'
import { pictureFormats } from '../../app/formats'
import { day, plural } from '../../app/format'
import { STAND_IN } from '../../app/samples'
import { href } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { Page } from '../../app/Shell'
import { Button, ButtonLink, EmptyState, Ghost, IconButton, Menu, Select, useGhosted, useTicks } from '../../ui'
import { loadFromGoogle } from '../../core/google/files'
import { fromPhotos, useAddPhotos } from '../docs/Docs'
import { projectOptions } from '../../app/options'

const STEP = 60
const PHOTOS: Doc[] = STAND_IN.doc.map(d => ({ ...d, format: 'file', file: { name: 'photo.jpg', mime: 'image/jpeg', size: 1 } }))
const isPicture = (d: Doc) => d.format === 'file' && /^(image|video)\//.test(d.file?.mime ?? '')

/**
 * Photos: Google lets no app look through a library any more, only take what the person picks in Google's own
 * window. So this shows the photos and videos that are in DevFlow, and brings in more.
 */
export function PhotosPage() {
  const projects = useProjects()
  const all = useLiveQuery(async () => (await db.docs.toArray()).filter(d => isLive(d) && isPicture(d)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [])
  const [only, setOnly] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [limit, setLimit] = useState(STEP)
  const shown = all?.filter(d => !only || (only === 'none' ? !d.projectId : d.projectId === only))
  const listRef = useRef<HTMLUListElement>(null)
  const ticks = useTicks<Doc>({ items: shown ?? [], loading: !shown, idOf: d => d.id, noun: ['photo', 'photos'], anchor: listRef, actions: rows => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: pictureFormats(rows), run: async (some, clear, as) => { if (await downloadPhotos(some, as)) clear() } },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (some, clear) => { if (await actMany('doc.delete', some.map(d => ({ id: d.id })), n => `Moved ${plural(n, 'photo')} to Trash`)) clear() } },
  ] })
  const into = only && only !== 'none' ? only : null
  const name = projects?.find(p => p.id === into)?.name
  const pick = async () => { setBusy(true); await fromPhotos(into); setBusy(false) }
  const add = useAddPhotos(into)
  useCommands({ 'photos.pick': !busy && pick, 'photos.upload': !add.busy && (() => add.choose()) })
  const upload = <Button icon={<Upload size={14} />} loading={add.busy} onClick={() => void add.choose()}>Add from this computer</Button>
  const button = <Button variant="primary" icon={<Plus size={14} />} loading={busy} aria-label="Pick from Google Photos" onClick={pick}>Pick<span className="hide-narrow">&nbsp;from Google Photos</span></Button>
  return (
    <Page title="Photos" icon={Image} count={shown?.length || undefined}
      actions={<><ButtonLink variant="ghost" href="https://photos.google.com/" target="_blank" rel="noreferrer" icon={<ArrowUpRight size={13} />}>Open Google Photos</ButtonLink>
        {!!projects?.length && <Select size="s" icon={<FolderKanban size={13} />} label="Project" prefix={only ? undefined : 'Project'} allowEmpty="All" value={only} options={[{ value: 'none', label: 'Unsorted' }, ...projectOptions(projects)]} onChange={setOnly} />}
        {/* Always here and always as wide: the project picker must not move when the project it picks has no photos. */}
        {upload}{button}{add.picker}</>}>
      <Ghost on={!shown}>{shown && !shown.length ? (
        <EmptyState art="docs" title={only ? 'No photos here yet' : 'No photos in DevFlow yet'}>Google lets apps have only the photos you pick, not your whole library. Pick some in Google’s window, and they show up here{name ? ` and in ${name}’s docs` : ''}.</EmptyState>
      ) : <>
        <div className="g-photo-bar">{ticks.all}<p className="faint g-note">Photos and videos you brought into DevFlow. Google doesn’t let apps list the rest of your library.</p>
          {!!shown?.length && (pictureFormats(shown).length
            ? <Menu label="Download all photos" placement="bottom-end" items={pictureFormats(shown)} onPick={as => void downloadPhotos(shown, as)} trigger={p => <Button size="s" variant="ghost" icon={<Download size={14} />} {...p}>Download all</Button>} />
            : <Button size="s" variant="ghost" icon={<Download size={14} />} onClick={() => void downloadPhotos(shown)}>Download all</Button>)}</div>
        <ul ref={listRef} className="g-photos">{(shown ?? PHOTOS).slice(0, limit).map(d => <Photo key={d.id} doc={d} project={projects?.find(p => p.id === d.projectId)?.name ?? 'Unsorted'} box={ticks.box(d)} />)}</ul>
        {shown && shown.length > limit && <div className="g-more"><Button size="s" onClick={() => setLimit(limit + STEP)}>Show {plural(Math.min(STEP, shown.length - limit), 'more')}</Button></div>}
      </>}</Ghost>
      {ticks.dock}
    </Page>
  )
}

function Photo({ doc, project, box: tick }: { doc: Doc; project: string; /** The box that ticks it. */ box: React.ReactNode }) {
  const box = useRef<HTMLLIElement>(null)
  const [near, setNear] = useState(false), ghosted = useGhosted()
  const [url, setUrl] = useState<string | null>(null)
  const video = doc.file!.mime.startsWith('video/')
  // Read from the database only when it is about to be seen: a hundred photos at once would be a lot of memory.
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '400px' })
    io.observe(box.current!)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near || ghosted) return
    let live = true, made: string | null = null
    void (async () => {
      const data = (await db.files.get(doc.id))?.data ?? ((doc.file!.store ?? 'github') !== 'github' ? await loadFromGoogle(doc).catch(() => null) : null)
      if (!data || !live) return
      made = URL.createObjectURL(new Blob([base64ToBytes(data)], { type: doc.file!.mime }))
      setUrl(made)
    })()
    return () => { live = false; if (made) URL.revokeObjectURL(made); setUrl(null) }
  }, [near, doc.id])
  return (
    <li ref={box}>
      <a href={href(placeHref(doc.projectId, 'docs', doc.id))} aria-label={`Open ${doc.title}`}>
        <span className="g-photo">{url ? video ? <video src={url} muted preload="metadata" /> : <img src={url} alt={doc.title} /> : <Image size={20} />}{video && <Video size={15} className="g-photo-kind" aria-label="Video" />}</span>
        <span className="g-name">{doc.title}</span><span className="faint">{project} · {day(doc.createdAt.slice(0, 10))}</span>
      </a>
      {tick}
      <span className="g-photo-acts">
        {pictureFormats([doc]).length ? <Menu label={`Download “${doc.title}” as`} placement="bottom-end" items={pictureFormats([doc])} onPick={as => void downloadPhotos([doc], as)} trigger={p => <IconButton small label={`Download “${doc.title}”`} {...p}><Download size={14} /></IconButton>} />
          : <IconButton small label={`Download “${doc.title}”`} onClick={() => void downloadPhotos([doc])}><Download size={14} /></IconButton>}
        <IconButton small label={`Copy location of “${doc.title}” for AI`} onClick={() => void copyLocation('doc', doc.id)}><MapPin size={14} /></IconButton>
        <IconButton small label={`Move “${doc.title}” to Trash`} onClick={() => act('doc.delete', { id: doc.id })}><Trash2 size={14} /></IconButton>
      </span>
    </li>
  )
}
