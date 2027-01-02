import type { Deploy, Place } from '../model/schemas'
import { deploysOf, type DeployResult, type GhDeployments } from './github'

/** One deploy of a place, whoever knows of it. */
export interface Past {
  id: string; place: Place; result: DeployResult; version: string; at: string; who: string | null; url: string; note: string; branch: string
  /** Written down here, so it can be changed. */
  own?: Deploy
}

/** Of these places, the newest first. */
export function historyOf(places: readonly Place[], deploys: readonly Deploy[], github: GhDeployments | null | undefined): Past[] {
  const byId = new Map(places.map(p => [p.id, p]))
  return [
    ...deploys.flatMap(d => {
      const place = byId.get(d.placeId)
      return place ? [{ id: d.id, place, result: d.result, version: d.version, at: d.at, who: d.createdBy, url: d.url, note: d.note, branch: '', own: d }] : []
    }),
    ...places.flatMap(place => (deploysOf(github, place) ?? []).map(({ site: _, ...d }) => ({ ...d, id: `${place.id}:${d.id}`, place, note: '' }))),
  ].sort((a, b) => b.at.localeCompare(a.at))
}
/** The last one that worked. */
export const liveOf = (history: readonly Past[], placeId: string) => history.find(p => p.place.id === placeId && p.result === 'succeeded')
/** The last one that ended, when it failed: what is live is older than it should be. */
export function failedOf(history: readonly Past[], placeId: string): Past | undefined {
  const last = history.find(p => p.place.id === placeId && (p.result === 'succeeded' || p.result === 'failed'))
  return last?.result === 'failed' ? last : undefined
}
