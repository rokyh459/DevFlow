import type { Note, Project, Task } from './schemas'
import { isClosed, isLive, taskKey } from './plan'

/** A handoff is a note of kind "handoff": what the next session needs to pick the work up. On a task, or (no task) on the whole project. */
export interface HandoffParts { done: string; next: string; watchOut?: string; branch?: string }

export const handoffBody = ({ done, next, watchOut, branch }: HandoffParts) => [
  `**Done**\n\n${done}`, `**Next**\n\n${next}`, watchOut && `**Watch out**\n\n${watchOut}`, branch && `**Branch:** \`${branch}\``,
].filter(Boolean).join('\n\n')

/** The parts of a handoff's text. One written freely has no `next`, and is shown as it is. */
export function readHandoff(body: string): Partial<HandoffParts> {
  const parts: Partial<HandoffParts> = {}
  const rest = body.replace(/^\*\*Branch:\*\*\s*`([^`\n]+)`\s*$/m, (_, branch: string) => { parts.branch = branch; return '' })
  const pieces = rest.split(/^\*\*(Done|Next|Watch out)\*\*[ \t]*$/m)
  if (pieces[0].trim()) return {} // text before the first heading: not in the format
  for (let i = 1; i < pieces.length; i += 2) {
    const key = ({ Done: 'done', Next: 'next', 'Watch out': 'watchOut' } as const)[pieces[i] as 'Done']
    if (parts[key] !== undefined) return {}
    parts[key] = pieces[i + 1].trim()
  }
  return parts.next ? parts : {}
}

/**
 * What to paste into an agent so it continues from this handoff. There can be several, so it says which one (what it
 * is about, who wrote it, when, its id) and carries the text itself: nothing to look up, and nothing to mix up.
 */
export function handoffPrompt(note: Note, project: Project, task: Task | null): string {
  const key = task && taskKey(task, project)
  const from = readHandoff(note.body).next ? 'continue from “Next”' : 'continue from there'
  return [
    `Pick up this handoff from DevFlow and ${from}.`,
    [`Project: ${project.name} (${project.key})`, `About: ${task ? `${key} “${task.title}”` : 'the whole project'}`,
      `Written: ${note.createdAt.slice(0, 16).replace('T', ' ')} UTC${note.createdBy ? ` by ${note.createdBy}` : ''}`, `Handoff id: ${note.id}`].join('\n'),
    `--- Handoff ---\n\n${note.body.trim()}\n\n--- End of handoff ---`,
    task ? `First call the DevFlow tool task_start with id "${key}": it claims the task and gives you the rest of its context.`
      : `First call the DevFlow tool overview with projectId "${project.key}" to see where the project stands now.`,
    `When what it asks for is finished, call handoff_done with id "${note.id}"${task ? ', or task_finish if that finishes the whole task' : ''}.`,
  ].join('\n\n')
}

/**
 * The handoffs still worth picking up, newest first. Each one for the whole project stays until it is marked done. Of a
 * task only the last one counts, and finishing the task settles it.
 */
export function currentHandoffs(notes: Note[], byId: Map<string, Task>): Note[] {
  const seen = new Set<string>()
  return notes.filter(n => isLive(n) && n.kind === 'handoff').sort((a, b) => b.id.localeCompare(a.id)).filter(n => {
    if (!n.taskId) return !n.doneAt
    if (seen.has(n.taskId)) return false
    seen.add(n.taskId)
    const task = byId.get(n.taskId)
    return !n.doneAt && !!task && isLive(task) && !isClosed(task)
  })
}
