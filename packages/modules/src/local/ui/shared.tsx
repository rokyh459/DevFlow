import type { ReactNode } from 'react'
import { Section } from '@devflow/kit/layout/Section'
import type { LocalService, ScriptRun } from '@devflow/core/local/client'
import type { Tone } from '@devflow/ui'

/** A part of a view. The only one there is has no heading: the view's own button says it. */
export const Part = ({ title, count, alone, actions, children }: { title: string; count?: ReactNode; alone: boolean; actions?: ReactNode; children: ReactNode }) =>
  (alone ? <section className="section" aria-label={title}>{children}</section> : <Section title={title} count={count} actions={actions}>{children}</Section>)

export interface State { text: string; tone: Tone }
/** How a script or a container is, in the same words in the list and in its log. An older helper doesn't say how it ended. */
export function runState(run: Pick<ScriptRun, 'running'> & Partial<ScriptRun> | null): State | null {
  if (!run) return null
  if (run.running) return { text: 'Running', tone: 'green' }
  if (run.code === undefined || run.stopped || run.lost) return { text: 'Stopped', tone: undefined }
  return run.code === 0 ? { text: 'Done', tone: undefined } : { text: run.code === null ? 'Failed' : `Failed (${run.code})`, tone: 'red' }
}
export function containerState(c: Pick<LocalService, 'running'> & Partial<LocalService>): State {
  if (!c.running) return { text: c.code ? `Stopped (${c.code})` : 'Stopped', tone: undefined }
  return c.health === 'unhealthy' ? { text: 'Unhealthy', tone: 'red' } : c.health === 'starting' ? { text: 'Starting', tone: 'amber' } : { text: 'Running', tone: 'green' }
}
