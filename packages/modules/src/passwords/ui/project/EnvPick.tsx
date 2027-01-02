import { Check } from 'lucide-react'
import type { Env } from '@devflow/core/model/environments'
import { joinEnvs } from '@devflow/core/secrets/envs'

/** Which environments a credential is for: at least one. `onChange` gets what goes in its `environment` field. */
export function EnvPick({ id, value, envs, onChange }: { id?: string; value: readonly Env[]; envs: readonly Env[]; onChange: (v: string) => void }) {
  const on = new Set(value.map(e => e.id))
  const flip = (env: string) => onChange(joinEnvs(envs.map(e => e.id).filter(x => (x === env ? !on.has(x) : on.has(x))), envs))
  return (
    <div id={id} className="pw-chips pw-envs" role="group" aria-label="Environments">{envs.map(e => {
      const chosen = on.has(e.id)
      return <button key={e.id} type="button" aria-pressed={chosen} aria-disabled={(chosen && on.size === 1) || undefined} onClick={() => { if (!chosen || on.size > 1) flip(e.id) }}>
        <Check size={13} aria-hidden="true" />{e.name}</button>
    })}</div>
  )
}
