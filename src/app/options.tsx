import React from 'react'
import { Minus, TriangleAlert } from 'lucide-react'
import type { Milestone, Project } from '../core/model/schemas'
import { PRIORITY } from '../core/model/schemas'
import type { DropdownOption } from '../ui'

/** A project's mark: its logo or its key, on its colour. The colour is also seen behind a see-through logo. */
export const ProjectMark = ({ project, size = 's' }: { project: { key: string; color: string | null; logo?: string | null }; size?: 's' | 'm' }) => (
  <span className={`project-mark ${size}`} data-logo={project.logo ? true : undefined} style={project.color ? { '--mark': project.color } as React.CSSProperties : undefined} aria-hidden="true">
    {project.logo ? <img src={project.logo} alt="" /> : project.key.slice(0, 3)}</span>
)

/**
 * Projects as dropdown choices: each with its mark, found by name, key or repo. Finished projects come last,
 * under their own heading, so a long list starts with the ones in use.
 */
export function projectOptions(projects: readonly Project[]): DropdownOption[] {
  const done = (p: Project) => p.status === 'Done'
  return [...projects.filter(p => !done(p)), ...projects.filter(done)].map(p => ({
    value: p.id, label: p.name, icon: <ProjectMark project={p} />,
    keywords: [p.key, p.repo].filter(Boolean).join(' '),
    group: done(p) ? 'Finished' : undefined,
  }))
}

/** Milestones of several projects as choices: under their project's name, in the order the projects are offered. */
export const milestoneOptions = (milestones: readonly Milestone[], projects: readonly Project[]): DropdownOption[] =>
  projectOptions(projects).flatMap(p => milestones.filter(m => m.projectId === p.value).map(m => ({
    value: m.id, label: m.title, icon: p.icon, keywords: `${p.label} ${p.keywords ?? ''}`, group: p.label,
  })))

const BARS: Partial<Record<string, number>> = { Low: 1, Medium: 2, High: 3 }

/** A priority's sign: three bars, as many filled as it is high (the rest faint); a red warning for Urgent. */
export const PriorityIcon = ({ priority, size = 14 }: { priority: string; size?: number }) => {
  if (priority === 'Urgent') return <TriangleAlert size={size} style={{ color: 'var(--red)' }} aria-hidden="true" />
  const filled = BARS[priority]
  if (!filled) return <Minus size={size} aria-hidden="true" />
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" style={filled === 3 ? { color: 'var(--amber)' } : undefined}>
      {[[2, 9, 3], [6.5, 6, 6], [11, 3, 9]].map(([x, y, h], i) => <rect key={i} x={x} y={y + 1} width="3" height={h + 1} rx="1" opacity={i < filled ? 1 : 0.28} />)}
    </svg>
  )
}

/** Priorities as choices, highest last as in PRIORITY; `none: false` leaves out "None". */
export const priorityOptions = ({ none = true, highestFirst = false } = {}) => {
  const list = PRIORITY.filter(p => none || p !== 'None').map(p => ({ value: p, label: p, icon: <PriorityIcon priority={p} /> }))
  return highestFirst ? list.reverse() : list
}
