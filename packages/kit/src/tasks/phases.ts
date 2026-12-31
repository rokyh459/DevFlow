import type { Milestone, Phase, Project } from '@devflow/core/model/schemas'
import type { DropdownOption } from '@devflow/ui'
import { projectOptions } from '../forms/options'

/*
 * A task is in a phase through its milestone, never by itself. Choosing a phase puts it in the milestone being worked
 * on there: the first that isn't completed.
 */

type Place = Pick<Milestone, 'id' | 'phaseId' | 'completedAt' | 'order'>
const byOrder = (a: { order: number; id: string }, b: { order: number; id: string }) => a.order - b.order || a.id.localeCompare(b.id)

/** The milestone a task goes to when this phase is chosen. It stays where it is when that is in the phase already. */
export function milestoneFor(phaseId: string | null, milestones: readonly Place[], now: string | null = null): string | null {
  if (!phaseId) return null
  const own = milestones.filter(m => m.phaseId === phaseId).sort(byOrder)
  return (own.find(m => m.id === now) ?? own.find(m => !m.completedAt) ?? own[0])?.id ?? null
}

/** Phases as choices, in roadmap order; with `projects`, under their project's name. One without a milestone can't hold a task yet. */
export function phaseOptions(phases: readonly Phase[], milestones: readonly Place[], projects?: readonly Project[]): DropdownOption[] {
  const used = new Set(milestones.map(m => m.phaseId))
  const choices = (list: readonly Phase[]) => [...list].sort(byOrder).map(p => (
    { value: p.id, label: p.title, ...(used.has(p.id) ? {} : { disabled: true, description: 'No milestones yet' }) }))
  if (!projects) return choices(phases)
  return projectOptions(projects).flatMap(o => choices(phases.filter(p => p.projectId === o.value))
    .map(p => ({ ...p, icon: o.icon, keywords: `${o.label} ${o.keywords ?? ''}`, group: o.label })))
}

/** One project's milestones as choices, in roadmap order, under the name of their phase. */
export function milestonesByPhase(milestones: readonly Milestone[], phases: readonly Phase[]): DropdownOption[] {
  const order = [...phases].sort(byOrder), known = new Set(order.map(p => p.id))
  const under = (list: Milestone[], group?: string) => list.sort(byOrder).map(m => ({ value: m.id, label: m.title, group }))
  const loose = milestones.filter(m => !m.phaseId || !known.has(m.phaseId))
  return [...order.flatMap(p => under(milestones.filter(m => m.phaseId === p.id), p.title)), ...under(loose, order.length ? 'No phase' : undefined)]
}
