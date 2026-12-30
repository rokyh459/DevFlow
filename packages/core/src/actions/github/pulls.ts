import { z } from 'zod'
import type { RestPull } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, define, issueName, num, path, text } from './kit'

define({
  name: 'pr.edit', title: 'Edit a pull request', description: 'Change the title, text or base branch of a pull request.',
  input: z.object({ ...base, number: num, title: z.string().trim().min(1).optional(), body: z.string().optional(), base: z.string().min(1).optional() }).strict(),
  preview(i, env) {
    if (i.title === undefined && i.body === undefined && i.base === undefined) throw new ActionError('Say what to change: title, body or base.')
    return { title: `Edit ${issueName(i.number, env)}`, details: [...text('Title', i.title), ...text('Text', i.body), ...text('Base branch', i.base)] }
  },
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/pulls/${i.number}`, { title: i.title, body: i.body, base: i.base })
    return { result: { number: i.number }, summary: `Edited PR #${i.number}` }
  },
})

const DRAFT = 'mutation($id:ID!){convertPullRequestToDraft(input:{pullRequestId:$id}){pullRequest{isDraft}}}'
const READY = 'mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}'
define({
  name: 'pr.draft', title: 'Draft or ready', description: 'Mark a pull request ready for review (draft: false), or turn it back into a draft (draft: true).',
  input: z.object({ ...base, number: num, draft: z.boolean() }).strict(),
  preview: (i, env) => ({ title: i.draft ? `Turn ${issueName(i.number, env)} into a draft` : `Mark ${issueName(i.number, env)} ready for review`, details: [] }),
  async run(i, env) {
    const pr = (await env.gh.call<RestPull>('GET', `${path(env)}/pulls/${i.number}`))!
    await env.gh.call('POST', '/graphql', { query: i.draft ? DRAFT : READY, variables: { id: pr.node_id } })
    return { result: { number: i.number, draft: i.draft }, summary: i.draft ? `Turned PR #${i.number} into a draft` : `Marked PR #${i.number} ready for review` }
  },
})

define({
  name: 'pr.update', title: 'Update a pull request’s branch', description: 'Bring the base branch’s new commits into a pull request’s branch (a merge commit on it).',
  input: z.object({ ...base, number: num, sha: z.string().optional().describe('The head commit shown; refused if the branch moved since') }).strict(),
  preview: (i, env) => ({ title: `Update the branch of ${issueName(i.number, env)}`, details: text('How', 'A merge commit from the base branch is added to it.') }),
  async run(i, env) {
    await env.gh.call('PUT', `${path(env)}/pulls/${i.number}/update-branch`, i.sha ? { expected_head_sha: i.sha } : {})
    return { result: { number: i.number }, summary: `Updated the branch of PR #${i.number}` }
  },
})

define({
  name: 'pr.reviewers', title: 'Ask for reviews', description: 'Ask people (logins) or teams (slugs) to review a pull request, or take the request back (remove).',
  input: z.object({ ...base, number: num, add: z.array(z.string()).default([]), remove: z.array(z.string()).default([]), teams: z.array(z.string()).default([]), removeTeams: z.array(z.string()).default([]) }).strict(),
  preview(i, env) {
    if (!i.add.length && !i.remove.length && !i.teams.length && !i.removeTeams.length) throw new ActionError('Name someone to add or remove.')
    return { title: `Review requests on ${issueName(i.number, env)}`, details: [...text('Ask', [...i.add, ...i.teams.map(t => `team ${t}`)].join(', ')), ...text('No longer ask', [...i.remove, ...i.removeTeams.map(t => `team ${t}`)].join(', '))] }
  },
  async run(i, env) {
    const at = `${path(env)}/pulls/${i.number}/requested_reviewers`
    if (i.add.length || i.teams.length) await env.gh.call('POST', at, { reviewers: i.add, team_reviewers: i.teams })
    if (i.remove.length || i.removeTeams.length) await env.gh.call('DELETE', at, { reviewers: i.remove, team_reviewers: i.removeTeams })
    return { result: { number: i.number }, summary: `Changed who reviews PR #${i.number}` }
  },
})
