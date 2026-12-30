import { z } from 'zod'
import { taskKey } from '../../model/plan'
import type { RestComment, RestIssue } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, define, issueName, linkTask, num, ownTask, path, text, type Env } from '../github/kit'

/**
 * Changes to a project's real repo. Never undoable from here, so they go through a gate when an agent asks:
 * check → describe exactly what will happen → a person allows it → do it on GitHub → record it locally.
 * Kept apart from execute(), which runs inside a database transaction and can't wait for the network.
 */

define({
  name: 'issue.open', title: 'Open an issue', description: 'Open a GitHub issue. Pass taskId to link it to a task.',
  input: z.object({ ...base, title: z.string().trim().min(1), body: z.string().default(''), labels: z.array(z.string()).default([]), assignees: z.array(z.string()).default([]), milestone: z.number().int().optional(), taskId: z.string().optional() }).strict(),
  async preview(i, env) { await ownTask(i.taskId, env); return { title: `Open an issue: ${i.title}`, details: [...text('Text', i.body), ...text('Labels', i.labels.join(', ')), ...text('Assignees', i.assignees.join(', ')), ...text('Milestone', i.milestone ? `#${i.milestone}` : null)] } },
  async run(i, env) {
    const r = (await env.gh.call<RestIssue>('POST', `${path(env)}/issues`, {
      title: i.title, body: i.body, labels: i.labels, assignees: i.assignees, ...(i.milestone ? { milestone: i.milestone } : {}),
    }))!
    await linkTask(env, i.taskId, 'issue', String(r.number))
    return { result: { number: r.number, url: r.html_url }, summary: `Opened issue #${r.number} “${i.title}”` }
  },
})

/** Only what is meant for the public: the task's title, description and acceptance list. Never its notes. */
async function taskAsIssue(taskId: string, env: Env) {
  const task = (await ownTask(taskId, env))!
  if (task.links.some(l => l.kind === 'issue' && l.repo.toLowerCase() === env.repo.toLowerCase())) throw new ActionError('This task already has an issue in this repo.', 'conflict')
  const list = task.acceptance.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n')
  return { title: task.title, body: [task.description, list && `### Done when\n\n${list}`, `_${taskKey(task, env.project)}_`].filter(Boolean).join('\n\n') }
}
define({
  name: 'task.publish', title: 'Publish a task as an issue', description: 'Open a GitHub issue from a task (title, description and acceptance list; never its notes) and link them.',
  input: z.object({ ...base, taskId: z.string() }).strict(),
  async preview(i, env) { const t = await taskAsIssue(i.taskId, env); return { title: `Open an issue: ${t.title}`, details: text('Text', t.body) } },
  async run(i, env) {
    const r = (await env.gh.call<RestIssue>('POST', `${path(env)}/issues`, await taskAsIssue(i.taskId, env)))!
    await linkTask(env, i.taskId, 'issue', String(r.number))
    return { result: { number: r.number, url: r.html_url }, summary: `Opened issue #${r.number} “${r.title}”` }
  },
})

define({
  name: 'issue.edit', title: 'Edit an issue', description: 'Change the title, text, labels, assignees or milestone (its number; null for none) of an issue or pull request.',
  input: z.object({ ...base, number: num, title: z.string().min(1).optional(), body: z.string().optional(), labels: z.array(z.string()).optional(), assignees: z.array(z.string()).optional(), milestone: z.number().int().nullable().optional() }).strict(),
  preview: (i, env) => ({ title: `Edit ${issueName(i.number, env)}`, details: [...text('New title', i.title), ...text('New text', i.body), ...text('Labels', i.labels && (i.labels.join(', ') || 'none')), ...text('Assignees', i.assignees && (i.assignees.join(', ') || 'none')), ...(i.milestone !== undefined ? text('Milestone', i.milestone === null ? 'none' : `#${i.milestone}`) : [])] }),
  async run({ projectId: _p, number, ...fields }, env) {
    const r = (await env.gh.call<RestIssue>('PATCH', `${path(env)}/issues/${number}`, fields))!
    return { result: { number, url: r.html_url }, summary: `Edited #${number}` }
  },
})
define({
  name: 'issue.comment', title: 'Comment', description: 'Comment on an issue or pull request.',
  input: z.object({ ...base, number: num, body: z.string().trim().min(1) }).strict(),
  preview: (i, env) => ({ title: `Comment on ${issueName(i.number, env)}`, details: text('Comment', i.body) }),
  async run(i, env) {
    const r = (await env.gh.call<RestComment>('POST', `${path(env)}/issues/${i.number}/comments`, { body: i.body }))!
    return { result: { url: r.html_url }, summary: `Commented on #${i.number}` }
  },
})
define({
  name: 'issue.close', title: 'Close', description: 'Close an issue, or a pull request without merging it.',
  input: z.object({ ...base, number: num, reason: z.enum(['completed', 'not_planned', 'duplicate']).default('completed') }).strict(),
  preview: (i, env) => ({ title: `Close ${issueName(i.number, env)}`, details: text('Reason', { completed: 'Completed', not_planned: 'Not planned', duplicate: 'Duplicate' }[i.reason]) }),
  async run(i, env) {
    const pr = env.snap?.pulls.some(p => p.number === i.number)
    await env.gh.call('PATCH', `${path(env)}/issues/${i.number}`, { state: 'closed', ...(pr ? {} : { state_reason: i.reason }) })
    return { result: { number: i.number }, summary: `Closed #${i.number}` }
  },
})
define({
  name: 'issue.reopen', title: 'Reopen', description: 'Reopen an issue or pull request.',
  input: z.object({ ...base, number: num }).strict(),
  preview: (i, env) => ({ title: `Reopen ${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/issues/${i.number}`, { state: 'open' })
    return { result: { number: i.number }, summary: `Reopened #${i.number}` }
  },
})
