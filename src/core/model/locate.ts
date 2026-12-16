import type { Milestone, Project } from './schemas'
import { taskKey } from './plan'

export type Locatable = 'task' | 'note' | 'doc' | 'milestone'

/**
 * Where something is, said so that an agent can find it: what it is, the project and milestone it is in, and the one
 * call that reads it in full. `title` is what to call it when the record has none of its own (a note).
 */
export function locationPrompt(type: Locatable, record: { id: string; title: string; number?: number | null; sourceUrl?: string | null }, { project, milestone, title }: { project?: Project | null; milestone?: Milestone | null; title?: string }): string {
  const key = type === 'task' && record.number && project ? taskKey({ number: record.number }, project) : null
  return [
    `This is about a ${type} in DevFlow:`,
    [`${type[0].toUpperCase()}${type.slice(1)}: ${key ? `${key} ` : ''}“${record.title || title || 'Untitled'}”`,
      `Project: ${project ? `${project.name} (${project.key})${project.repo ? `, repo ${project.repo}` : ''}` : 'none, it is in Unsorted'}`,
      milestone && `Milestone: ${milestone.title}`, record.sourceUrl && `Source: ${record.sourceUrl}`, `Id: ${record.id}`].filter(Boolean).join('\n'),
    `Read it with the DevFlow tool get: { "type": "${type}", "id": "${key ?? record.id}" }`,
  ].join('\n\n')
}
