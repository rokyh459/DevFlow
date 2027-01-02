import { checkPlaces, checkText, FAILS, type Checks } from '@devflow/core/deployments/check'
import { deploysOf, readOf, refreshDeployments, type GhDeployments } from '@devflow/core/deployments/github'
import { isLocal } from '@devflow/core/deployments/places'
import { db, getKV, setKV } from '@devflow/core/database/db'
import { environmentsOf, isProduction } from '@devflow/core/model/environments'
import { isLive } from '@devflow/core/model/plan'
import type { Place, Project } from '@devflow/core/model/schemas'
import { isOn } from '@devflow/core/modules/flags'
import { notifyAll, type NotifyInput } from '@devflow/core/notify/notify'
import { getAuth } from '@devflow/core/session'

/* In the background: whether Production answers, and whether a deploy failed. */

const EVERY = 5 * 60_000, KEY = 'deployments:watched'
const routeOf = (p: Place) => `projects/${p.projectId}/deployments?env=${p.environment}`

/** Once for each time it went down. */
export const downNotices = (places: readonly Place[], checks: Checks): NotifyInput[] => places.flatMap(p => {
  const c = checks[p.id]
  return c && !c.ok && c.url === p.url && c.fails >= FAILS
    ? [{ kind: 'app.place_down', projectId: p.projectId, route: routeOf(p), dedupeKey: `down:${p.id}:${c.since}`, title: `${p.name} doesn’t answer`, body: `${checkText(c)} · ${p.url}` }] : []
})

/** Those that failed since the last read. With none before, there is nothing to compare. */
export function failedNotices(places: readonly Place[], before: GhDeployments | null, now: GhDeployments): NotifyInput[] {
  if (!before) return []
  return places.flatMap(p => {
    const had = p.github ? deploysOf(before, p) : undefined
    if (!had) return []
    const known = new Set(had.filter(d => d.result === 'failed').map(d => d.id))
    return (deploysOf(now, p) ?? []).filter(d => d.result === 'failed' && d.at > (had.at(-1)?.at ?? before.at) && !known.has(d.id)).map(d => ({
      kind: 'app.deploy_failed', projectId: p.projectId, route: routeOf(p), dedupeKey: `deploy:${readOf(now, p)?.repo}:${d.id}`.toLowerCase(),
      title: `The deploy of ${p.name} failed`, body: [d.version, d.branch].filter(Boolean).join(' · '),
    }))
  })
}

export async function watchDeployments({ read }: { read: boolean }): Promise<void> {
  if (Date.now() - await getKV(KEY, 0) < EVERY) return
  const places = (await db.places.toArray()).filter(isLive)
  if (!places.length) return
  await setKV(KEY, Date.now())
  const found = await db.projects.bulkGet([...new Set(places.map(p => p.projectId))]), projects = found.filter((p): p is Project => !!p && isLive(p))
  const live = new Map(projects.map(p => [p.id, new Set(environmentsOf(p).filter(isProduction).map(e => e.id))]))
  const production = places.filter(p => p.url && !isLocal(p.url) && live.get(p.projectId)?.has(p.environment))
  await notifyAll(downNotices(production, await checkPlaces(production)))
  if (!read || !isOn('github.repos') || !await getAuth()) return
  for (const project of projects) {
    const own = places.filter(p => p.projectId === project.id && p.github)
    if (!own.some(p => p.repo || project.repo)) continue
    const { before, now } = await refreshDeployments(project)
    await notifyAll(failedNotices(own, before, now))
  }
}
