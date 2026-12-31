import React from 'react'
import { useRoute } from '@devflow/kit/routing/router'
import { Routines } from './Routines'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { RunPage } from './Run'
import { Today } from './Today'

const Insights = React.lazy(() => import('./Insights'))
const Journal = React.lazy(() => import('./Journal'))
/** The picture from before a reload stays until the page's code is in. */
function Hold() { useHoldSnapshot(true); return null }

/** #/routine is today; the others are under it. #/routine/run/<id> goes through one, a habit at a time. */
export function RoutinePages() {
  const [, page, id] = useRoute().path
  if (page === 'insights' || page === 'journal') return <React.Suspense fallback={<Hold />}>{page === 'journal' ? <Journal /> : <Insights />}</React.Suspense>
  return page === 'routines' ? <Routines /> : page === 'run' && id ? <RunPage key={id} id={id} /> : <Today />
}
