import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useLinkedCount } from '@devflow/kit/computer/shared'
import { every } from '@devflow/kit/registry/registry'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { readSeen, writeSeen } from '@devflow/ui'

interface Seen { counts: Record<string, number>; google: boolean }

/**
 * What the tabs of a project say, and whether Google has one. A count that comes later pushes the tabs after it aside, so until
 * all are here it is what it was last time. `waiting`: there was no last time, and the row is better not seen yet.
 */
export function useTabCounts(id: string, google: boolean | undefined): Seen & { waiting: boolean } {
  const data = useLinkedCount(id)
  const read = useLiveQuery(async () => {
    // One that can't be read leaves its tab without a count, not the whole row waiting.
    const all = await Promise.all(every('projectTabs').flatMap(t => (t.count ? [t.count(id).catch(() => 0).then(n => [t.path, n] as const)] : [])))
    return { id, counts: Object.fromEntries(all) as Record<string, number> }
  }, [id])
  const key = `tabs:${id}`, ready = read?.id === id && data !== undefined && google !== undefined
  const now: Seen | null = ready ? { counts: { ...read.counts, data }, google } : null, text = now && JSON.stringify(now)
  useHoldSnapshot(!ready)
  useEffect(() => { if (text) writeSeen(key, JSON.parse(text)) }, [key, text])
  const shown = now ?? readSeen<Seen | null>(key, null)
  return { counts: shown?.counts ?? {}, google: shown?.google ?? false, waiting: !shown }
}
