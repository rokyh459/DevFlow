import React, { useState } from 'react'
import type { Project } from '@devflow/core/model/schemas'
import { HelperSetup } from '@devflow/kit/computer/HelperSetup'
import { useHelper } from '@devflow/kit/computer/shared'
import { setParam, useRoute } from '@devflow/kit/routing/router'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { lazyOf } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'
import { Segmented } from '@devflow/ui'
import './data-tab.css'

const Loading = () => { useHoldSnapshot(true); return null }

/** A project's Data tab: what it is connected to, its API requests, and whatever else a module puts here. */
export function DataTab({ project }: { project: Project }) {
  const { path, params } = useRoute(), views = every('projectData'), asked = params.get('view'), view = views.find(v => v.value === asked) ?? views[0]
  const { helper, check } = useHelper(), [row, setRow] = useState<HTMLElement | null>(null)
  if (!view) return null
  if (helper.state !== 'ready' && helper.state !== 'checking') return <HelperSetup helper={helper} check={check} />
  const one = path[3] ? views.find(v => v.open)?.open : undefined, One = one && lazyOf(one)
  if (One) return <React.Suspense fallback={<Loading />}><One project={project} id={path[3]} ready={helper.state === 'ready'} /></React.Suspense>
  const View = lazyOf(view.load)
  return (
    <div className="stack">
      <div className="data-tools">
        {views.length > 1 && <Segmented label="View" value={view.value} onChange={v => setParam('view', v === views[0].value ? null : v)} options={views.map(v => ({ value: v.value, label: v.label }))} />}
        <div ref={setRow} className="data-tools-row" />
      </div>
      <React.Suspense fallback={<Loading />}><View project={project} ready={helper.state === 'ready'} row={row} /></React.Suspense>
    </div>
  )
}
