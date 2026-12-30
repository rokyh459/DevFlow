import { z } from 'zod'
import type { GraphAnswer } from '../../github/wire/graph'
import type { RestRepo } from '../../github/wire/repos'
import type { RestIssue, RestMilestone } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, define, issueName, num, path, text, type Env } from './kit'

define({
  name: 'issue.lock', title: 'Lock a conversation', description: 'Lock an issue’s or pull request’s conversation (locked: false unlocks it), with an optional reason.',
  input: z.object({ ...base, number: num, locked: z.boolean().default(true), reason: z.enum(['off-topic', 'too heated', 'resolved', 'spam']).optional() }).strict(),
  preview: (i, env) => ({ title: `${i.locked ? 'Lock' : 'Unlock'} the conversation on ${issueName(i.number, env)}`, details: text('Reason', i.reason) }),
  async run(i, env) {
    if (i.locked) await env.gh.call('PUT', `${path(env)}/issues/${i.number}/lock`, i.reason ? { lock_reason: i.reason } : {})
    else await env.gh.call('DELETE', `${path(env)}/issues/${i.number}/lock`)
    return { result: { number: i.number, locked: i.locked }, summary: `${i.locked ? 'Locked' : 'Unlocked'} #${i.number}` }
  },
})

const nodeOf = async (env: Env, number: number) =>
  (await env.gh.call<RestIssue>('GET', `${path(env)}/issues/${number}`))!.node_id
const mutate = async <T = unknown>(env: Env, query: string, variables: Record<string, unknown>) => {
  const r = await env.gh.call<GraphAnswer<T>>('POST', '/graphql', { query, variables })
  if (r?.errors?.length) throw new ActionError(r.errors[0].message)
  return r?.data
}

define({
  name: 'issue.pin', title: 'Pin an issue', description: 'Pin an issue to the top of the repo’s issues (pinned: false unpins it). A repo has at most three.',
  input: z.object({ ...base, number: num, pinned: z.boolean().default(true) }).strict(),
  preview: (i, env) => ({ title: `${i.pinned ? 'Pin' : 'Unpin'} ${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    await mutate(env, i.pinned ? 'mutation($id:ID!){pinIssue(input:{issueId:$id}){issue{id}}}' : 'mutation($id:ID!){unpinIssue(input:{issueId:$id}){issue{id}}}', { id: await nodeOf(env, i.number) })
    return { result: { number: i.number }, summary: `${i.pinned ? 'Pinned' : 'Unpinned'} #${i.number}` }
  },
})

define({
  name: 'issue.transfer', title: 'Transfer an issue', description: 'Move an issue to another repo of the same owner. Always asks.',
  input: z.object({ ...base, number: num, to: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'owner/name') }).strict(),
  always: () => true,
  preview(i, env) {
    if (i.to.split('/')[0].toLowerCase() !== env.repo.split('/')[0].toLowerCase()) throw new ActionError('GitHub moves issues only between repos of the same owner.')
    return { title: `Move ${issueName(i.number, env)} to ${i.to}`, details: text('Note', 'Its labels and milestone stay behind when the other repo doesn’t have them.') }
  },
  async run(i, env) {
    const target = await env.gh.call<RestRepo>('GET', `/repos/${i.to}`)
    const d = await mutate<{ transferIssue?: { issue?: { number: number; url: string } } }>(env, 'mutation($id:ID!,$repo:ID!){transferIssue(input:{issueId:$id,repositoryId:$repo}){issue{number url}}}', { id: await nodeOf(env, i.number), repo: target!.node_id })
    const moved = d?.transferIssue?.issue
    return { result: { number: moved?.number, url: moved?.url }, summary: `Moved #${i.number} to ${i.to}` }
  },
})

const reaction = z.enum(['+1', '-1', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'])
define({
  name: 'issue.react', title: 'React', description: 'Add a reaction to an issue, a pull request or one of its comments (commentId).',
  input: z.object({ ...base, number: num, commentId: z.number().int().optional(), content: reaction }).strict(),
  preview: (i, env) => ({ title: `React ${i.content} to ${i.commentId ? 'a comment on ' : ''}${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    await env.gh.call('POST', i.commentId ? `${path(env)}/issues/comments/${i.commentId}/reactions` : `${path(env)}/issues/${i.number}/reactions`, { content: i.content })
    return { result: { number: i.number }, summary: `Reacted ${i.content} on #${i.number}` }
  },
})

define({
  name: 'issue.comment.edit', title: 'Edit a comment', description: 'Change the text of a comment on an issue or pull request.',
  input: z.object({ ...base, number: num, commentId: z.number().int(), body: z.string().trim().min(1) }).strict(),
  preview: (i, env) => ({ title: `Edit a comment on ${issueName(i.number, env)}`, details: text('New text', i.body) }),
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/issues/comments/${i.commentId}`, { body: i.body })
    return { result: { commentId: i.commentId }, summary: `Edited a comment on #${i.number}` }
  },
})

define({
  name: 'issue.comment.delete', title: 'Delete a comment', description: 'Delete a comment on an issue or pull request. Always asks.',
  input: z.object({ ...base, number: num, commentId: z.number().int() }).strict(),
  always: () => true,
  preview: (i, env) => ({ title: `Delete a comment on ${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/issues/comments/${i.commentId}`)
    return { result: { commentId: i.commentId }, summary: `Deleted a comment on #${i.number}` }
  },
})

define({
  name: 'issue.sub', title: 'Sub-issues', description: 'Make an issue a sub-issue of another (add), or take it out (remove). Give issue numbers.',
  input: z.object({ ...base, number: num, add: z.array(num).default([]), remove: z.array(num).default([]) }).strict(),
  preview(i, env) {
    if (!i.add.length && !i.remove.length) throw new ActionError('Name an issue to add or remove.')
    return { title: `Sub-issues of ${issueName(i.number, env)}`, details: [...text('Add', i.add.map(n => `#${n}`).join(', ')), ...text('Take out', i.remove.map(n => `#${n}`).join(', '))] }
  },
  async run(i, env) {
    const idOf = async (n: number) => (await env.gh.call<RestIssue>('GET', `${path(env)}/issues/${n}`))!.id
    for (const n of i.add) await env.gh.call('POST', `${path(env)}/issues/${i.number}/sub_issues`, { sub_issue_id: await idOf(n) })
    for (const n of i.remove) await env.gh.call('DELETE', `${path(env)}/issues/${i.number}/sub_issue`, { sub_issue_id: await idOf(n) })
    return { result: { number: i.number }, summary: `Changed the sub-issues of #${i.number}` }
  },
})

/* ── Labels and milestones ── */

const color = z.string().regex(/^#?[0-9a-f]{6}$/i, 'A colour like #a2eeef').transform(c => c.replace('#', '').toLowerCase())
define({
  name: 'label.create', title: 'Create a label', description: 'Create a label in the repo.',
  input: z.object({ ...base, name: z.string().trim().min(1), color, description: z.string().default('') }).strict(),
  preview: i => ({ title: `Create label ${i.name}`, details: [...text('Colour', `#${i.color}`), ...text('Description', i.description)] }),
  async run(i, env) {
    await env.gh.call('POST', `${path(env)}/labels`, { name: i.name, color: i.color, description: i.description })
    return { result: { name: i.name }, summary: `Created label ${i.name}` }
  },
})
define({
  name: 'label.edit', title: 'Edit a label', description: 'Rename a label, or change its colour or description. Issues keep it.',
  input: z.object({ ...base, name: z.string().min(1), to: z.string().trim().min(1).optional(), color: color.optional(), description: z.string().optional() }).strict(),
  preview: i => ({ title: `Edit label ${i.name}`, details: [...text('New name', i.to), ...text('Colour', i.color && `#${i.color}`), ...text('Description', i.description)] }),
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/labels/${encodeURIComponent(i.name)}`, { new_name: i.to, color: i.color, description: i.description })
    return { result: { name: i.to ?? i.name }, summary: `Edited label ${i.name}` }
  },
})
define({
  name: 'label.delete', title: 'Delete a label', description: 'Delete a label; every issue loses it. Always asks.',
  input: z.object({ ...base, name: z.string().min(1) }).strict(),
  always: () => true,
  preview: i => ({ title: `Delete label ${i.name}`, details: text('Note', 'Every issue and pull request with it loses it.') }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/labels/${encodeURIComponent(i.name)}`)
    return { result: { name: i.name }, summary: `Deleted label ${i.name}` }
  },
})

const due = z.string().regex(/^\d{4}-\d\d-\d\d$/).nullable().optional().describe('YYYY-MM-DD; null for none')
const dueOn = (d: string | null | undefined) => (d === undefined ? undefined : d === null ? null : `${d}T07:00:00Z`)
define({
  name: 'milestone.create', title: 'Create a milestone', description: 'Create a GitHub milestone (issues can be put in it).',
  input: z.object({ ...base, title: z.string().trim().min(1), description: z.string().default(''), due }).strict(),
  preview: i => ({ title: `Create milestone ${i.title}`, details: [...text('Due', i.due), ...text('Description', i.description)] }),
  async run(i, env) {
    const m = (await env.gh.call<RestMilestone>('POST', `${path(env)}/milestones`, { title: i.title, description: i.description, due_on: dueOn(i.due) ?? undefined }))!
    return { result: { number: m.number, url: m.html_url }, summary: `Created milestone ${i.title}` }
  },
})
define({
  name: 'milestone.edit', title: 'Edit a milestone', description: 'Change a milestone’s title, description or due date, or close it (state: closed) or open it again.',
  input: z.object({ ...base, number: num, title: z.string().trim().min(1).optional(), description: z.string().optional(), due, state: z.enum(['open', 'closed']).optional() }).strict(),
  preview: i => ({ title: i.state === 'closed' ? `Close milestone ${i.title ?? `#${i.number}`}` : i.state === 'open' ? `Open milestone ${i.title ?? `#${i.number}`} again` : `Edit milestone ${i.title ?? `#${i.number}`}`, details: [...text('Due', i.due === null ? 'none' : i.due), ...text('Description', i.description)] }),
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/milestones/${i.number}`, { title: i.title, description: i.description, due_on: dueOn(i.due), state: i.state })
    return { result: { number: i.number }, summary: `${i.state === 'closed' ? 'Closed' : i.state === 'open' ? 'Opened' : 'Edited'} milestone ${i.title ?? `#${i.number}`}` }
  },
})
define({
  name: 'milestone.delete', title: 'Delete a milestone', description: 'Delete a milestone; its issues stay, without it. Always asks.',
  input: z.object({ ...base, number: num, title: z.string().optional() }).strict(),
  always: () => true,
  preview: i => ({ title: `Delete milestone ${i.title ?? `#${i.number}`}`, details: text('Note', 'Its issues stay, without a milestone.') }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/milestones/${i.number}`)
    return { result: { number: i.number }, summary: `Deleted milestone ${i.title ?? `#${i.number}`}` }
  },
})
