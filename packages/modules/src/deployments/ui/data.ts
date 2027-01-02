import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { allowCheck, checkPlaces, keptChecks, mayCheck, type Check } from '@devflow/core/deployments/check'
import { keptDeployments, readOf, refreshDeployments, type GhDeployments } from '@devflow/core/deployments/github'
import { historyOf, type Past } from '@devflow/core/deployments/history'
import type { Place, Project } from '@devflow/core/model/schemas'
import { isOn } from '@devflow/core/modules/flags'
import { can } from '@devflow/core/platform/can'
import { useRecords } from '@devflow/kit/data/hooks'
import { useGhosted, writeSeen } from '@devflow/ui'

const FRESH = 2 * 60_000
export interface Deployments { places: Place[]; history: Past[]; github: GhDeployments | null }

/** What is drawn while it is read: what was there last time, and the first time nothing, as in most projects. */
export const NOTHING: Deployments = { places: [], history: [], github: null }
export const seenKey = (projectId: string) => `deployments:${projectId}`
const KEPT = 10

/** Where a project runs and what was deployed there. Undefined until it is read; GitHub's part comes when it does. */
export function useDeployments(project: Project): Deployments | undefined {
  const ghosted = useGhosted(), { id, repo } = project, on = !ghosted && isOn('github.repos')
  const places = useRecords('place', p => p.projectId === id, [id]), deploys = useRecords('deploy', d => d.projectId === id, [id])
  const repos = places && [...new Set(places.map(p => p.repo).filter(Boolean))].sort().join('\n'), asks = on && (!!repo || !!repos)
  const kept = useLiveQuery(async () => ({ now: asks ? await keptDeployments({ id, repo }) : null }), [id, repo, asks])
  const names = places && [...new Set(places.map(p => p.github).filter(Boolean))].sort().join('\n')
  useEffect(() => {
    if (!asks || names === undefined) return
    void keptDeployments({ id, repo }).then(now => {
      const known = names.split('\n').every(n => !n || (now && [now, ...Object.values(now.others ?? {})].some(r => n in r.items)))
      const all = (repos ?? '').split('\n').every(r => !r || readOf(now, { repo: r }))
      if (!now || !known || !all || Date.now() - Date.parse(now.at) > FRESH) return refreshDeployments({ id, repo })
    })
  }, [asks, id, repo, names, repos])
  const all = useMemo(() => places && deploys && kept && {
    places: [...places].sort((a, b) => a.order - b.order), history: historyOf(places, deploys, kept.now), github: kept.now,
  }, [places, deploys, kept])
  useEffect(() => {
    if (!all || ghosted) return
    const github = all.github && { ...all.github, others: undefined, items: Object.fromEntries(Object.entries(all.github.items).map(([name, of]) => [name, of.slice(0, 1)])) }
    writeSeen(seenKey(id), { ...all, history: all.history.slice(0, KEPT), github })
  }, [all, ghosted, id])
  return all
}

/** What is known of the addresses, asked again when the tab opens. `ask` is there for one DevFlow may not ask yet. */
export function useChecks(places: readonly Place[]) {
  const ghosted = useGhosted(), [asks, setAsks] = useState<Record<string, boolean>>({}), kept = useLiveQuery(keptChecks)
  const key = places.map(p => `${p.id} ${p.url}`).join('\n')
  const look = async () => {
    setAsks(Object.fromEntries(await Promise.all(places.map(async p => [p.id, !!p.url && can('anyHost') && !await mayCheck(p.url)] as const))))
    await checkPlaces(places)
  }
  useEffect(() => { if (!ghosted) void look() }, [key, ghosted])
  return {
    of: (p: Place): Check | undefined => { const c = kept?.[p.id]; return c?.url === p.url ? c : undefined },
    ask: (p: Place) => (asks[p.id] ? async () => { if (await allowCheck(p.url)) await look() } : undefined),
  }
}
