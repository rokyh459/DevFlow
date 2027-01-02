import { failedOf, liveOf } from '@devflow/core/deployments/history'
import type { Check } from '@devflow/core/deployments/check'
import { isProduction, type Env } from '@devflow/core/model/environments'
import type { Place } from '@devflow/core/model/schemas'
import { ago, plural } from '@devflow/kit/data/format'
import type { Deployments } from './data'

/** Each environment at a glance: what is live there and what is wrong. The chosen one is shown below. */
export function EnvCards({ envs, env, data, checkOf, onChange }: {
  envs: readonly Env[]; env: Env; data: Deployments; checkOf: (p: Place) => Check | undefined; onChange: (id: string) => void
}) {
  return (
    <div className="env-cards" role="group" aria-label="Environment">{envs.map(e => {
      const places = data.places.filter(p => p.environment === e.id), live = places.flatMap(p => liveOf(data.history, p.id) ?? []).sort((a, b) => b.at.localeCompare(a.at))[0]
      const wrong = places.some(p => checkOf(p)?.ok === false) ? 'Doesn’t answer' : places.some(p => failedOf(data.history, p.id)) ? 'Last deploy failed' : ''
      return (
        <button key={e.id} type="button" className="card env-card" aria-pressed={e.id === env.id} onClick={() => onChange(e.id)}>
          <span className="env-card-name" data-production={isProduction(e) || undefined}>{e.name}</span>
          <strong data-none={!live || undefined}>{live ? live.version : places.length ? 'Not deployed' : 'Nothing yet'}</strong>
          {places.length > 0 && <span className="env-card-foot" data-wrong={!!wrong || undefined}>
            {[wrong || (live && `Live ${ago(live.at)}`), places.length > 1 && plural(places.length, 'place')].filter(Boolean).join(' · ') || plural(places.length, 'place')}</span>}
        </button>
      )
    })}</div>
  )
}
