import { z } from 'zod'
import type { GraphAnswer } from '../../github/wire/graph'
import type { RestReview, RestReviewComment } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, define, issueName, num, path, text } from './kit'

const lineComment = z.object({
  path: z.string().min(1), line: z.number().int().positive(), side: z.enum(['LEFT', 'RIGHT']).default('RIGHT'),
  startLine: z.number().int().positive().optional().describe('For a comment on several lines: the first one'), body: z.string().trim().min(1),
}).strict()
const EVENT = { APPROVE: 'Approve', REQUEST_CHANGES: 'Ask for changes', COMMENT: 'Comment' } as const

define({
  name: 'pr.review', title: 'Review a pull request', description: 'Submit a review: approve, ask for changes, or comment; with comments on lines of the changed files (a ```suggestion block proposes a change).',
  input: z.object({ ...base, number: num, event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']), body: z.string().default(''), comments: z.array(lineComment).max(50).default([]), sha: z.string().optional().describe('The head commit reviewed') }).strict(),
  preview(i, env) {
    if (i.event !== 'APPROVE' && !i.body.trim() && !i.comments.length) throw new ActionError('Say something: a comment, or comments on lines.')
    return { title: `${EVENT[i.event]} on ${issueName(i.number, env)}`, details: [...text('Review', i.body), ...i.comments.map(c => ({ label: `${c.path}:${c.startLine ? `${c.startLine}–` : ''}${c.line}`, text: c.body }))] }
  },
  async run(i, env) {
    const r = (await env.gh.call<RestReview>('POST', `${path(env)}/pulls/${i.number}/reviews`, {
      event: i.event, body: i.body || undefined, commit_id: i.sha,
      comments: i.comments.map(c => ({ path: c.path, line: c.line, side: c.side, body: c.body, ...(c.startLine && c.startLine < c.line ? { start_line: c.startLine, start_side: c.side } : {}) })),
    }))!
    return { result: { id: r.id, url: r.html_url }, summary: `${EVENT[i.event] === 'Comment' ? 'Reviewed' : EVENT[i.event] === 'Approve' ? 'Approved' : 'Asked for changes on'} PR #${i.number}` }
  },
})

define({
  name: 'pr.line.comment', title: 'Comment on a line', description: 'Comment on a line (or lines) of a pull request’s changed files right away, outside a review.',
  input: z.object({ ...base, number: num, sha: z.string().min(7).describe('The head commit'), ...lineComment.shape }).strict(),
  preview: (i, env) => ({ title: `Comment on ${i.path}:${i.line} in ${issueName(i.number, env)}`, details: text('Comment', i.body) }),
  async run(i, env) {
    const r = (await env.gh.call<RestReviewComment>('POST', `${path(env)}/pulls/${i.number}/comments`, { commit_id: i.sha, path: i.path, line: i.line, side: i.side, body: i.body, ...(i.startLine && i.startLine < i.line ? { start_line: i.startLine, start_side: i.side } : {}) }))!
    return { result: { id: r.id, url: r.html_url }, summary: `Commented on ${i.path}:${i.line} in PR #${i.number}` }
  },
})

define({
  name: 'pr.line.reply', title: 'Reply in a review thread', description: 'Reply to a comment on a line of a pull request.',
  input: z.object({ ...base, number: num, commentId: z.number().int(), body: z.string().trim().min(1) }).strict(),
  preview: (i, env) => ({ title: `Reply in a review thread on ${issueName(i.number, env)}`, details: text('Reply', i.body) }),
  async run(i, env) {
    const r = (await env.gh.call<RestReviewComment>('POST', `${path(env)}/pulls/${i.number}/comments/${i.commentId}/replies`, { body: i.body }))!
    return { result: { id: r.id, url: r.html_url }, summary: `Replied in a review thread on PR #${i.number}` }
  },
})

const RESOLVE = 'mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}'
const UNRESOLVE = 'mutation($id:ID!){unresolveReviewThread(input:{threadId:$id}){thread{isResolved}}}'
define({
  name: 'pr.thread.resolve', title: 'Resolve a review thread', description: 'Mark a review thread resolved (resolved: false opens it again).',
  input: z.object({ ...base, number: num, threadId: z.string().min(1), resolved: z.boolean().default(true) }).strict(),
  preview: (i, env) => ({ title: `${i.resolved ? 'Resolve' : 'Reopen'} a review thread on ${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    const r = await env.gh.call<GraphAnswer<unknown>>('POST', '/graphql', { query: i.resolved ? RESOLVE : UNRESOLVE, variables: { id: i.threadId } })
    if (r?.errors?.length) throw new ActionError(r.errors[0].message)
    return { result: { threadId: i.threadId }, summary: `${i.resolved ? 'Resolved' : 'Reopened'} a review thread on PR #${i.number}` }
  },
})

define({
  name: 'pr.review.dismiss', title: 'Dismiss a review', description: 'Dismiss a review that asked for changes, with a reason. Always asks.',
  input: z.object({ ...base, number: num, reviewId: z.number().int(), message: z.string().trim().min(1) }).strict(),
  always: () => true,
  preview: (i, env) => ({ title: `Dismiss a review on ${issueName(i.number, env)}`, details: text('Reason', i.message) }),
  async run(i, env) {
    await env.gh.call('PUT', `${path(env)}/pulls/${i.number}/reviews/${i.reviewId}/dismissals`, { message: i.message, event: 'DISMISS' })
    return { result: { reviewId: i.reviewId }, summary: `Dismissed a review on PR #${i.number}` }
  },
})
