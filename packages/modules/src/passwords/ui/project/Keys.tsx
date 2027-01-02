import { Fragment, useState } from 'react'
import { Copy, Eye, EyeOff, Plus, RefreshCw } from 'lucide-react'
import type { Entry, EnvValue } from '@devflow/core/secrets/entry'
import { todayUtc } from '@devflow/core/secrets/dates'
import { isProduction, type Env } from '@devflow/core/model/environments'
import { day } from '@devflow/kit/data/format'
import { Button, Field, IconButton } from '@devflow/ui'
import { copySecret } from '../copy'
import { markUsed, type Item } from '../data'
import { openDetail, Value } from '../Detail'
import { SecretInput } from '../SecretField'
import { openReplace } from './Replace'

/** Said with what is copied, so that the live key isn't pasted by mistake. */
export const inEnv = (name: string, env: Env) => `${name} (${env.name})`

/** A key, with its value in the environment that is chosen. Its service is above it. */
export function KeyRow({ item, env }: { item: Item; env: Env }) {
  const { entry: e, id } = item, [shown, setShown] = useState<string | null>(null), value = e.envs[env.id]?.value ?? '', open = shown === env.id
  return (
    <div className="row pw-row pw-key" data-testid="key-row" data-none={!value || undefined}>
      <button type="button" className="row-open" aria-label={e.title} onClick={() => { openDetail(id); void markUsed(id) }} />
      <span className="pw-names"><span className="row-title pw-mono">{e.title}</span></span>
      {value ? <>
        <span className="pw-mono pw-shown" data-secret data-open={open || undefined}>{open ? value : '••••••••'}</span>
        <span className="row-actions pw-always">
          <IconButton small label={`${open ? 'Hide' : 'Show'} ${e.title}`} aria-pressed={open} onClick={() => setShown(open ? null : env.id)}>{open ? <EyeOff size={14} />
            : <Eye size={14} />}</IconButton>
          <IconButton small label={`Copy ${e.title}`} onClick={() => { void copySecret(inEnv(e.title, env), value); void markUsed(id) }}><Copy size={14} /></IconButton>
        </span></>
        : <span className="row-actions pw-always">
          <IconButton small label={`Add a value to ${e.title}`} onClick={() => openReplace(id, env.id)}><Plus size={14} /></IconButton></span>}
    </div>
  )
}

/** In the details: a line for each environment, also where it has no value yet. One that was replaced shows until when the old one works. */
export const EnvValues = ({ entry: e, envs, onSet }: { entry: Entry; envs: readonly Env[]; onSet: (env: string) => void }) => <>{envs.map(env => {
  const v = e.envs[env.id]
  if (!v?.value) return (
    <div key={env.id} className="pw-value"><dt>{env.name}</dt><dd className="faint">Not set</dd>
      <span className="pw-tools"><Button size="s" variant="ghost" icon={<Plus size={13} />} aria-label={`Add the value (${env.name})`} onClick={() => onSet(env.id)}>Add</Button></span></div>
  )
  return <Fragment key={env.id}>
    <Value label={env.name} says={inEnv('Value', env)} value={v.value} hidden warn={isProduction(env)}>
      <IconButton small label={`Replace the value (${env.name})`} onClick={() => onSet(env.id)}><RefreshCw size={14} /></IconButton></Value>
    {v.before && v.until && v.until >= todayUtc() && <Value label={`Old, until ${day(v.until)}`} says={`Old value (${env.name})`} value={v.before} hidden />}</Fragment>
})}</>

const none: EnvValue = { value: '', before: '', until: null }
/** In the form: a value for each environment. */
export const EnvFields = ({ value, envs, onChange }: { value: Entry['envs']; envs: readonly Env[]; onChange: (v: Entry['envs']) => void }) => <>{envs.map(env => (
  <Field key={env.id} label={env.name}>
    <SecretInput value={value[env.id]?.value ?? ''} onChange={e => onChange({ ...value, [env.id]: { ...none, ...value[env.id], value: e.target.value } })} /></Field>
))}</>
