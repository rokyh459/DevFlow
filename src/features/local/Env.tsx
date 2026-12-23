import React, { useEffect } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { local, type EnvPlace } from '../../core/local/client'
import { plural } from '../../app/format'
import { Section } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Button, Card, EmptyState, Ghost, Pill } from '../../ui'
import { useLoad } from '../databases/shared'

/** What the .env files lack beside their example, and the other way round. The helper tells names of keys, never a value. */
export function Env({ folder }: { folder: string }) {
  const { data, error, reload } = useLoad(`folder-env:${folder}`, () => local.env(folder))
  useEffect(() => { addEventListener('focus', reload); return () => removeEventListener('focus', reload) }, [reload])
  if (error) return <EmptyState art="missing" title="The .env files can’t be read" actions={<Button variant="primary" onClick={reload}>Try again</Button>}>{error.message}</EmptyState>
  if (!data) return <Ghost><Places places={[{ dir: '', example: '.env.example', files: ['.env'], count: 4, missing: ['DATABASE_URL'], extra: [] }]} /></Ghost>
  if (!data.places.length) return <EmptyState art="search" title="No .env files here">DevFlow compares .env with .env.example, here and in the folders of a workspace, and says which keys are missing.</EmptyState>
  return <Places places={data.places} />
}

const said = (p: EnvPlace) => p.error ?? (!p.files.length ? `There is no .env yet. ${p.example} has ${plural(p.missing.length, 'key')}.`
  : !p.example ? `${plural(p.count, 'key')}, and no .env.example to compare with.`
  : !p.missing.length && !p.extra.length ? `Every key in ${p.example} is set, and the other way round.` : `${plural(p.count, 'key')} in ${p.files.join(' and ')}, compared with ${p.example}.`)

const Places = ({ places }: { places: EnvPlace[] }) => (
  <Section title="Settings files" count={places.length} hint="Only the names of keys are read out. Values stay in the files.">
    {places.map(p => (
      <Card key={p.dir} className="env-place" role="group" aria-label={p.dir || 'This folder'}>
        <header><KeyRound size={16} aria-hidden="true" /><h3>{p.dir || 'This folder'}</h3>
          {!p.error && (p.missing.length ? <Pill tone="amber">{p.missing.length} missing</Pill> : p.example && p.files.length ? <Pill tone="green">Complete</Pill> : null)}</header>
        <p className="muted">{said(p)}</p>
        {p.missing.length > 0 && <Keys title={`Missing from ${p.files[0] ?? '.env'}`} keys={p.missing} />}
        {p.extra.length > 0 && <Keys title={`Not in ${p.example}`} keys={p.extra} />}
      </Card>
    ))}
  </Section>
)

function Keys({ title, keys }: { title: string; keys: string[] }) {
  const copy = () => void navigator.clipboard.writeText(keys.map(k => `${k}=\n`).join('')).then(() => useUi.getState().toast({ text: `Copied ${plural(keys.length, 'line')}, without values` }))
  return (
    <section className="env-keys" aria-label={title}>
      <div><h4>{title}</h4><Button size="s" icon={<Copy size={12} />} onClick={copy} aria-label={`Copy: ${title}`}>Copy</Button></div>
      <ul>{keys.map(k => <li key={k} className="mono">{k}</li>)}</ul>
    </section>
  )
}
