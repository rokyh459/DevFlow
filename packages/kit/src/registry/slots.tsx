import React from 'react'
import type { Doc, Project, Task } from '@devflow/core/model/schemas'
import type { HomeProps } from './parts'
import { every } from './registry'

/*
 * Places on a page that modules fill. `<Slot name="home" />` shows what those that are on put there. Their code comes
 * on its own; a page that would jump when it arrives waits for it first (`withSlot`).
 */

/** What each place tells those that fill it. */
interface Places { home: object; corner: object; overview: { project: Project }; taskFacts: { task: Task }; linkedFile: { doc: Doc }; homeSide: HomeProps; homeMore: HomeProps; homeWide: HomeProps
  deployment: { project: Project; env: string }; projectHead: { project: Project }; projectAside: { project: Project } }
type Name = keyof Places
type Load<P> = () => Promise<React.ComponentType<P>>
type Any = React.ComponentType<never>
const here = new Map<unknown, Any>(), views = new Map<unknown, Any>()
const fetched = <P,>(load: Load<P>) => load().then(C => { here.set(load, C as Any); return C })

/** The same component for the same code, each time it is asked for: another one would start over what is on the page. */
export function lazyOf<P>(load: Load<P>): React.ComponentType<P> {
  if (!views.has(load)) views.set(load, here.get(load) ?? (React.lazy(() => fetched(load as Load<object>).then(C => ({ default: C }))) as unknown as Any))
  return views.get(load) as unknown as React.ComponentType<P>
}
/** Fetches it ahead, so that it is there at once when it is opened. */
export const warm = <P,>(load: Load<P>) => { if (!here.has(load)) void fetched(load).catch(() => {}) }

export function Slot<N extends Name>({ name, ...props }: { name: N } & Places[N]) {
  return <>{every(name).map(({ module, load }) => { const C = lazyOf(load as Load<object>); return <React.Suspense key={module} fallback={null}><C {...props} /></React.Suspense> })}</>
}
/** A page's code together with that of what modules put on it. */
export const withSlot = <T,>(page: () => Promise<T>, ...names: Name[]) => async () => (await Promise.all([page(), ...names.flatMap(n => every(n).map(x => fetched(x.load as Load<object>)))]))[0] as T
/** The code of what fills a place, before something that shows it opens. */
export const ready = async (list: { load: unknown }[]) => { await Promise.all(list.map(x => (here.has(x.load) ? null : fetched(x.load as Load<object>)))) }
