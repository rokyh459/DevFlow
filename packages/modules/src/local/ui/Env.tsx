import React, { useEffect } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import type { EnvPlace } from '@devflow/core/local/client'
import { plural } from '@devflow/kit/data/format'
import { Section } from '@devflow/kit/layout/Section'
import { useUi } from '@devflow/kit/data/state'
import { Button, Card, EmptyState, Ghost, Pill } from '@devflow/ui'
import { keyGroups } from './envGroups'
import type { useLoad } from '@devflow/kit/computer/shared'

/** What the .env files lack beside their example, and the other way round. The helper tells names of keys, never a value. */
export function Env({ data, error, reload }: Pick<ReturnType<typeof useLoad<{ places: EnvPlace[] }>>, 'data' | 'error' | 'reload'>) {
  useEffect(() => { addEventListener('focus', reload); return () => removeEventListener('focus', reload) }, [reload])
  if (error) return <EmptyState art="missing" title="The .env files can’t be read" actions={<Button variant="primary" onClick={reload}>Try again</Button>}>{error.message}</EmptyState>
  if (!data) return <Ghost><Places places={[{ dir: '', example: '.env.example', files: ['.env'], count: 4, missing: ['DATABASE_URL'], extra: [] }]} /></Ghost>
  if (!data.places.length) return <EmptyState art="search" title="No .env files here">Add a .env.example to see which keys are missing.</EmptyState>
  return <Places places={data.places} />
}

/** Only what the lists under it don't say. */
const said = (p: EnvPlace) => p.error ?? (!p.files.length ? null : !p.example ? `${plural(p.count, 'key')}, and no .env.example to compare with.`
  : !p.missing.length && !p.extra.length ? plural(p.count, 'key') : null)

const Places = ({ places }: { places: EnvPlace[] }) => (
  <Section title="Settings files" count={places.length} hint="Values are never read out.">
    {places.map(p => (
      <Card key={p.dir} className="env-place" role="group" aria-label={p.dir || 'This folder'}>
        <header><KeyRound size={16} aria-hidden="true" /><h3>{p.dir || 'This folder'}</h3>
          {!p.error && (p.missing.length ? <Pill tone="amber">{p.missing.length} missing</Pill> : p.example && p.files.length ? <Pill tone="green">Complete</Pill> : null)}</header>
        {said(p) && <p className="muted">{said(p)}</p>}
        {p.missing.length > 0 && <Keys title={p.files[0] ? `Missing from ${p.files[0]}` : 'No .env yet'} keys={p.missing} />}
        {p.extra.length > 0 && <Keys title={`Not in ${p.example}`} keys={p.extra} />}
      </Card>
    ))}
  </Section>
)

function Keys({ title, keys }: { title: string; keys: string[] }) {
  const groups = keyGroups(keys)
  const copy = () => void navigator.clipboard.writeText(keys.map(k => `${k}=\n`).join('')).then(() => useUi.getState().toast({ text: `Copied ${plural(keys.length, 'line')}, without values` }))
  return (
    <section className="env-keys" aria-label={title}>
      <div><h4>{title}</h4><Button size="s" icon={<Copy size={12} />} onClick={copy} aria-label={`Copy: ${title}`}>Copy</Button></div>
      <div className="env-groups" data-one={groups.length === 1 || undefined}>{groups.map(g => (
        <div key={g.name} className="env-group">
          {groups.length > 1 && <h5 className="label">{g.name || 'Other'}<span className="count">{g.keys.length}</span></h5>}
          <ul aria-label={g.name || 'Other'}>{g.keys.map(k => <li key={k} className="mono">{g.name && <span>{g.name}_</span>}{g.name ? k.slice(g.name.length + 1) : k}</li>)}</ul>
        </div>))}</div>
    </section>
  )
}
