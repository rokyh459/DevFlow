import React, { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ExternalLink, Github, HardDrive, Image, Monitor, Paperclip, RefreshCw } from 'lucide-react'
import { db } from '../../database/db'
import { filesUsage, GITHUB_ADVISED, googleUsage, localUsage, repoUsage, type Part, type Place } from '../../core/storage/usage'
import { ago, fileSize, plural } from '../../app/format'
import { useGoogle } from '../../app/google'
import { placeHref, useProjects } from '../../app/hooks'
import { href } from '../../app/router'
import { Thumb, docPicture } from '../../app/Thumb'
import { Button, ButtonLink } from '../../ui'
import { kindOf } from '../google/Files'
import { SetGroup, SetNote, SetRow } from './parts'

const PLACES: Record<Place, { label: string; icon: React.ReactNode }> = {
  github: { label: 'GitHub', icon: <Github size={16} /> }, drive: { label: 'Google Drive', icon: <HardDrive size={16} /> }, photos: { label: 'Google Photos', icon: <Image size={16} /> },
}

/** Read when shown and on Refresh. Each place on its own: one that fails doesn't hide the others. */
function useUsage<T>(read: () => Promise<T>, key: unknown) {
  const [s, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    let live = true
    set(old => ({ data: old.data, loading: true }))
    read().then(data => { if (live) set({ data, loading: false }) }, e => { if (live) set({ error: (e as Error).message, loading: false }) })
    return () => { live = false }
  }, [read, key])
  return s
}

/** A place: what is left in big, then one bar of how full it is, split into what takes the space, the most first.
 *  Each part is a shade of one colour, and the list under the bar is its key. */
function PlaceRow({ icon, title, hint, main, share, label, parts }: { icon: React.ReactNode; title: React.ReactNode; hint: React.ReactNode; main: string; share: number | null; label: string; parts: Part[] }) {
  const shown = parts.filter(p => p.size > 0).sort((a, b) => b.size - a.size)
  const all = shown.reduce((n, p) => n + p.size, 0) || 1
  const full = share === null ? undefined : share >= 0.95 ? 'red' : share >= 0.8 ? 'amber' : undefined
  return (
    <SetRow icon={icon} title={title} hint={hint} below={
      <div className="storage-detail" data-full={full}>
        {share !== null && (
          <div className="storage-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, share) * 100)}
            title={share < 0.01 ? 'Less than 1% used' : `${Math.round(share * 100)}% used`}>
            {shown.map((p, i) => <i key={p.label} data-n={i} style={{ width: `${(p.size / all) * Math.min(1, share) * 100}%` }} />)}
          </div>
        )}
        {shown.length > 0 && <ul className="storage-parts">{shown.map((p, i) => (
          <li key={p.label}>
            {share !== null && <i className="storage-key" data-n={i} aria-hidden="true" />}
            <span className="storage-label">{p.page ? <a className="set-link" href={href(p.page)}>{p.label}</a> : p.label}{p.count ? <span> · {plural(p.count.n, p.count.of)}</span> : null}</span>
            <span className="storage-size">{fileSize(p.size)}</span>
          </li>
        ))}</ul>}
      </div>}>
      <strong className="storage-main">{main}</strong>
    </SetRow>
  )
}
const StateRow = ({ icon, title, error }: { icon: React.ReactNode; title: string; error?: string }) =>
  <SetRow icon={icon} title={title} hint={error ? `Couldn’t be read: ${error}` : 'Measuring…'} />

export function Storage() {
  const docs = useLiveQuery(() => db.docs.toArray(), [])
  const projects = useProjects() ?? []
  const google = useGoogle()
  const [round, setRound] = useState(0)
  const again = useCallback(() => setRound(n => n + 1), [])
  const here = useUsage(localUsage, round)
  const repo = useUsage(repoUsage, round)
  const account = useUsage(googleUsage, `${round} ${google?.email} ${google?.services.join()}`)
  if (!docs) return null
  const files = filesUsage(docs)
  const split = (Object.keys(PLACES) as Place[]).filter(p => files.places[p].count).map(p => `${fileSize(files.places[p].size)} in ${PLACES[p].label}`)
  const inDrive = files.places.drive
  return (
    <>
      <SetGroup title="Space" actions={<Button size="s" variant="ghost" icon={<RefreshCw size={13} />} loading={here.loading || repo.loading || account.loading} onClick={again}>Refresh</Button>}>
        {here.data
          ? <PlaceRow icon={<Monitor size={16} />} title="This computer" main={here.data.left === null ? `${fileSize(here.data.used)} used` : `${fileSize(here.data.left)} left`}
            hint={`${fileSize(here.data.used)} used by DevFlow.`}
            share={here.data.left === null ? null : here.data.used / ((here.data.used + here.data.left) || 1)} label="Used on this computer" parts={here.data.parts} />
          : <StateRow icon={<Monitor size={16} />} title="This computer" error={here.error} />}
        {repo.data
          ? <PlaceRow icon={<Github size={16} />} title={<a className="set-link" href={`https://github.com/${repo.data.repo}`} target="_blank" rel="noreferrer">GitHub backup<ExternalLink size={12} /></a>}
            main={`${fileSize(Math.max(0, GITHUB_ADVISED - repo.data.used))} left`}
            hint={`${fileSize(repo.data.used)} used of the 10 GB GitHub advises for a repo.`}
            share={repo.data.used / GITHUB_ADVISED} label="Used of what GitHub advises" parts={repo.data.parts} />
          : repo.data === null ? <SetRow icon={<Github size={16} />} title="GitHub backup" hint="The backup isn’t set up yet." />
            : <StateRow icon={<Github size={16} />} title="GitHub backup" error={repo.error} />}
        {account.data
          ? <PlaceRow icon={<HardDrive size={16} />} title={<a className="set-link" href="https://one.google.com/storage" target="_blank" rel="noreferrer">Google account<ExternalLink size={12} /></a>}
            main={account.data.limit === null ? 'No limit' : `${fileSize(Math.max(0, account.data.limit - account.data.used))} left`}
            hint={`${fileSize(account.data.used)} used${account.data.limit === null ? '' : ` of ${fileSize(account.data.limit)}`}. ${inDrive.count ? `${fileSize(inDrive.size)} of it is ${plural(inDrive.count, 'file')} DevFlow keeps in Drive.` : 'Shared by Drive, Gmail and Photos; DevFlow keeps no files there.'}`}
            share={account.data.limit ? account.data.used / account.data.limit : null} label="Used in your Google account" parts={account.data.parts} />
          : account.data === null ? <SetRow icon={<HardDrive size={16} />} title="Google account" hint="Connect Google Drive to see how much space is left."><ButtonLink size="s" href={href('settings/connections')}>Connect</ButtonLink></SetRow>
            : <StateRow icon={<HardDrive size={16} />} title="Google account" error={account.error} />}
      </SetGroup>
      <SetGroup title={<>Attached files{files.count > 0 && <span className="set-group-about">{plural(files.count, 'file')} · {fileSize(files.size)}{split.length > 1 && ` · ${split.join(', ')}`}{files.count > files.largest.length && ' · the largest'}</span>}</>}>
        {!files.count && <SetRow icon={<Paperclip size={16} />} title="No files yet" hint="Files you attach to a project are listed here, the largest first." />}
        {files.largest.map(({ doc, place, size }) => {
          const kind = kindOf({ name: doc.file!.name, mimeType: doc.file!.mime }), Icon = kind.icon
          return (
            <SetRow key={doc.id} icon={<Thumb picture={docPicture(doc)} icon={<Icon size={16} />} />} title={<a className="set-link" href={doc.deletedAt ? href('trash') : href(placeHref(doc.projectId, 'docs', doc.id))}>{doc.title}</a>}
              hint={[kind.label, projects.find(p => p.id === doc.projectId)?.name ?? 'Unsorted', `in ${PLACES[place].label}`, doc.deletedAt ? 'in the trash' : `added ${ago(doc.createdAt)}`].join(' · ')}>
              <span className="storage-size">{fileSize(size)}</span>
            </SetRow>
          )
        })}
      </SetGroup>
      <SetNote>The GitHub repo keeps earlier versions of everything, so it doesn’t get smaller when you delete something. GitHub measures it now and then, so the number can lag behind.</SetNote>
    </>
  )
}
