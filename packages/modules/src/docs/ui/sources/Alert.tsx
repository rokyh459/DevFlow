import { useEffect } from 'react'
import { decide } from '@devflow/core/notify/gate'
import { getPrefs } from '@devflow/core/notify/prefs'
import { plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { navigate } from '@devflow/kit/routing/router'
import { freshIn, type Fresh } from './fresh'
import { openReview } from './open'
import { useSources } from './store'
import { whatChanged } from '../../sources/words'

/** What was told already. Outside the component: it may be drawn anew. */
const told = new Map<string, Set<string>>()
let last: { label: string; run(): void } | undefined

async function tell(fresh: Fresh[]) {
  const prefs = await getPrefs()
  const wanted = fresh.filter(f => decide({ kind: 'app.source_changed', source: 'app', projectId: f.projectId }, prefs, new Date()).store)
  if (!wanted.length) return
  const [{ link, change }] = wanted, single = wanted.length === 1, together = wanted.every(f => f.link === link)
  const { toasts, dismiss, toast } = useUi.getState()
  // A file that is saved again and again has one alert, not a pile of them.
  const old = toasts.find(t => t.action && t.action === last)
  if (old) dismiss(old.id)
  last = { label: 'Review', run: () => (together ? openReview(link, single ? change.path : undefined) : navigate('inbox/docs')) }
  toast({ text: single ? `${change.name}: ${whatChanged(change)}` : `${plural(wanted.length, 'file')} changed`, action: last })
}

/** On every page: says it once when a file that docs listen to changed. */
export function SourceAlert() {
  const looked = useSources(null)
  useEffect(() => {
    const fresh = freshIn(looked, told)
    if (fresh.length) tell(fresh).catch(e => console.warn('[DevFlow] a changed file wasn’t told about:', (e as Error).message))
  }, [looked])
  return null
}
