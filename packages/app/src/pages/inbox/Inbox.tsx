import { isOn } from '@devflow/core/modules/flags'
import { Suspense, useEffect, useState } from 'react'
import { Page } from '@devflow/kit/layout/Page'
import { type Scope } from '@devflow/kit/data/hooks'
import { UNSORTED } from '@devflow/kit/routing/nav'
import { useRoute } from '@devflow/kit/routing/router'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { lazyOf, warm } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'
import { Segmented } from '@devflow/ui'

const KEY = 'devflow-scope'
const SCOPES: { value: Scope; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'project', label: 'In a project' }, { value: 'none', label: 'No project' }]
const saved = (): Scope => SCOPES.find(s => s.value === localStorage.getItem(KEY))?.value ?? 'all'

const Loading = () => { useHoldSnapshot(true); return null }

/** All tasks, docs and notes: those of every project, and what belongs to none (also what was caught in passing). */
export function InboxPage() {
  const { path } = useRoute()
  const [chosen, setScope] = useState(saved), scope = isOn('projects') ? chosen : 'all'
  const page = UNSORTED.find(i => i.path === `inbox/${path[1]}`) ?? UNSORTED[0]
  const own = every('allPages').find(p => p.path === (path[1] ?? '')), Own = own && lazyOf(own.load)
  const One = own?.open && lazyOf(own.open)
  useEffect(() => { if (own?.open) warm(own.open) }, [own])
  if (One && path[2]) return <Suspense fallback={<Loading />}><One id={path[2]} scope={scope} /></Suspense>
  return (
    <Page title={page.label} icon={page.icon}
      views={isOn('projects') && <Segmented size="s" label="Show" value={scope} options={SCOPES} onChange={s => { localStorage.setItem(KEY, s); setScope(s) }} />}>
      {Own ? <Suspense fallback={<Loading />}><Own scope={scope} /></Suspense> : null}
    </Page>
  )
}
