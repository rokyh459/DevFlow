import { z } from 'zod'
import { ACCESS, ACCESS_NAMES, alertPath, collaborators, discussions, protection, protectionPath, rawProtection, UNPROTECTED, type Protection } from '../../github/safety'
import type { RepoAnswer } from '../../github/wire/graph'
import type { RestCodeAlert, RestDependencyAlert, RestExceptions, RestSecretAlert } from '../../github/wire/safety'
import type { RestPull } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, define, issueName, num, path, text, type Detail } from './kit'

/* Alerts, discussions, who may work in the repo, its rules, and what its workflows are given. */

/* ── Security alerts ── */

const REASONS = {
  dependency: { wont_fix: 'tolerable_risk', false_positive: 'inaccurate', used_in_tests: 'not_used', fixed: 'fix_started' },
  code: { wont_fix: "won't fix", false_positive: 'false positive', used_in_tests: 'used in tests', fixed: null },
  secret: { wont_fix: 'wont_fix', false_positive: 'false_positive', used_in_tests: 'used_in_tests', fixed: 'revoked' },
} as const
const REASON_NAMES = { wont_fix: 'Won’t fix', false_positive: 'False alarm', used_in_tests: 'Not used in production', fixed: 'Being fixed, or revoked' }
const kind = z.enum(['dependency', 'code', 'secret'])
define({
  name: 'alert.close', title: 'Dismiss a security alert', description: 'Dismiss a security alert with a reason. fixed: a fix is on its way, or the secret was revoked (not for code alerts, which close by themselves). Always asks.',
  input: z.object({ ...base, kind, number: num, reason: z.enum(['wont_fix', 'false_positive', 'used_in_tests', 'fixed']), comment: z.string().max(280).optional() }).strict(),
  always: () => true,
  async preview(i, env) {
    if (!REASONS[i.kind][i.reason]) throw new ActionError('A code alert closes by itself once the fix is on the default branch.')
    const a = env.via === 'agent' ? await env.gh.call<Partial<RestDependencyAlert & RestCodeAlert & RestSecretAlert>>('GET', `${path(env)}/${alertPath(i.kind)}/${i.number}`) : null
    return { title: `Dismiss ${i.kind === 'secret' ? 'secret' : i.kind} alert #${i.number}`, details: [...text('Alert', a?.security_advisory?.summary ?? a?.rule?.description ?? a?.secret_type_display_name), ...text('Why', REASON_NAMES[i.reason]), ...text('Comment', i.comment)] }
  },
  async run(i, env) {
    const reason = REASONS[i.kind][i.reason]
    await env.gh.call('PATCH', `${path(env)}/${alertPath(i.kind)}/${i.number}`, i.kind === 'secret' ? { state: 'resolved', resolution: reason, ...(i.comment ? { resolution_comment: i.comment } : {}) } : { state: 'dismissed', dismissed_reason: reason, ...(i.comment ? { dismissed_comment: i.comment } : {}) })
    return { result: { number: i.number }, summary: `Dismissed alert #${i.number}` }
  },
})
define({
  name: 'alert.reopen', title: 'Open an alert again', description: 'Open a dismissed security alert again.',
  input: z.object({ ...base, kind, number: num }).strict(),
  preview: i => ({ title: `Open ${i.kind} alert #${i.number} again`, details: [] }),
  async run(i, env) { await env.gh.call('PATCH', `${path(env)}/${alertPath(i.kind)}/${i.number}`, { state: 'open' }); return { result: { number: i.number }, summary: `Opened alert #${i.number} again` } },
})
define({
  name: 'alert.enable', title: 'Turn on Dependabot alerts', description: 'Have GitHub watch the dependencies for known vulnerabilities; fixes: true also lets it open pull requests that fix them. Always asks.',
  input: z.object({ ...base, fixes: z.boolean().default(false) }).strict(), always: () => true,
  preview: i => ({ title: 'Turn on Dependabot alerts', details: i.fixes ? text('Fixes', 'Dependabot opens pull requests by itself') : [] }),
  async run(i, env) {
    await env.gh.call('PUT', `${path(env)}/vulnerability-alerts`)
    if (i.fixes) await env.gh.call('PUT', `${path(env)}/automated-security-fixes`)
    return { result: {}, summary: 'Turned on Dependabot alerts' }
  },
})

/* ── Discussions ── */

const node = z.string().regex(/^[\w=+/-]{4,200}$/, 'Give the id GitHub gave')
const DISCUSSION = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){discussion(number:$number){id title}}}'
const findDiscussion = async (env: Parameters<typeof path>[0], number: number) => {
  const [owner, name] = env.repo.split('/')
  const d = (await env.gh.graphql<RepoAnswer<{ discussion?: { id: string; title: string } | null }>>(DISCUSSION, { owner, name, number })).repository?.discussion
  if (!d) throw new ActionError(`There is no discussion #${number}.`, 'not_found')
  return d
}
define({
  name: 'discussion.open', title: 'Start a discussion', description: 'Start a GitHub discussion in a category, by name.',
  input: z.object({ ...base, title: z.string().trim().min(1).max(256), body: z.string().min(1), category: z.string().default('General') }).strict(),
  preview: i => ({ title: `Start a discussion: ${i.title}`, details: [...text('Category', i.category), ...text('Text', i.body)] }),
  async run(i, env) {
    const d = await discussions(env.repo, null, env.gh)
    if (!d.on) throw new ActionError('Discussions are off in this repo. Turn them on in its settings.', 'conflict')
    const c = d.categories.find(c => c.name.toLowerCase() === i.category.toLowerCase())
    if (!c) throw new ActionError(`There is no category “${i.category}”. Use: ${d.categories.map(c => c.name).join(', ')}.`)
    const r = (await env.gh.graphql<{ createDiscussion: { discussion: { number: number; url: string } } }>('mutation($input:CreateDiscussionInput!){createDiscussion(input:$input){discussion{number url}}}', { input: { repositoryId: d.repoId, categoryId: c.id, title: i.title, body: i.body } })).createDiscussion.discussion
    return { result: r, summary: `Started discussion #${r.number}` }
  },
})
define({
  name: 'discussion.comment', title: 'Answer a discussion', description: 'Comment on a discussion, or reply to one of its comments (replyTo: the comment’s id).',
  input: z.object({ ...base, number: num, body: z.string().trim().min(1), replyTo: node.optional() }).strict(),
  preview: i => ({ title: `${i.replyTo ? 'Reply' : 'Comment'} in discussion #${i.number}`, details: text('Text', i.body) }),
  async run(i, env) {
    const d = await findDiscussion(env, i.number)
    const c = (await env.gh.graphql<{ addDiscussionComment: { comment: { id: string; url: string } } }>('mutation($input:AddDiscussionCommentInput!){addDiscussionComment(input:$input){comment{id url}}}', { input: { discussionId: d.id, body: i.body, ...(i.replyTo ? { replyToId: i.replyTo } : {}) } })).addDiscussionComment.comment
    return { result: c, summary: `Commented in discussion #${i.number}` }
  },
})
define({
  name: 'discussion.answer', title: 'Mark the answer', description: 'Mark a comment as the answer to a discussion, or take that back (on: false).',
  input: z.object({ ...base, commentId: node, on: z.boolean().default(true) }).strict(),
  preview: i => ({ title: i.on ? 'Mark a comment as the answer' : 'Unmark the answer', details: [] }),
  async run(i, env) {
    const m = i.on ? 'markDiscussionCommentAsAnswer' : 'unmarkDiscussionCommentAsAnswer'
    await env.gh.graphql(`mutation($id:ID!){${m}(input:{id:$id}){discussion{number}}}`, { id: i.commentId })
    return { result: {}, summary: i.on ? 'Marked the answer' : 'Unmarked the answer' }
  },
})
define({
  name: 'discussion.close', title: 'Close a discussion', description: 'Close a discussion, or open it again (closed: false).',
  input: z.object({ ...base, number: num, closed: z.boolean().default(true) }).strict(),
  preview: i => ({ title: `${i.closed ? 'Close' : 'Open'} discussion #${i.number}${i.closed ? '' : ' again'}`, details: [] }),
  async run(i, env) {
    const d = await findDiscussion(env, i.number), m = i.closed ? 'closeDiscussion' : 'reopenDiscussion'
    await env.gh.graphql(`mutation($id:ID!){${m}(input:{discussionId:$id}){discussion{number}}}`, { id: d.id })
    return { result: {}, summary: `${i.closed ? 'Closed' : 'Opened'} discussion #${i.number}${i.closed ? '' : ' again'}` }
  },
})

/* ── Who may work in it ── */

const login = z.string().regex(/^[a-z\d](?:[a-z\d-]{0,38})$/i, 'That isn’t a GitHub login')
define({
  name: 'access.set', title: 'Give someone access', description: 'Invite someone (login) to the repo, or change what they may do: pull (read), triage, push (write), maintain, admin. Always asks.',
  input: z.object({ ...base, login, access: z.enum(ACCESS).default('push') }).strict(), always: () => true,
  preview: (i, env) => ({ title: `Give ${i.login} access to ${env.repo}`, details: text('They may', ACCESS_NAMES[i.access]) }),
  async run(i, env) {
    // Someone who is only invited has the invitation changed: asking again would keep the old access.
    const waiting = (await collaborators(env.repo, env.gh)).find(c => c.invitation && c.login.toLowerCase() === i.login.toLowerCase())
    if (waiting) await env.gh.call('PATCH', `${path(env)}/invitations/${waiting.invitation}`, { permissions: { pull: 'read', push: 'write' }[i.access as string] ?? i.access })
    const r = waiting ? null : await env.gh.call('PUT', `${path(env)}/collaborators/${i.login}`, { permission: i.access })
    return { result: { invited: !!r }, summary: r ? `Invited ${i.login}` : `${i.login} has ${ACCESS_NAMES[i.access].toLowerCase()} access` }
  },
})
define({
  name: 'access.remove', title: 'Remove someone’s access', description: 'Take away someone’s access to the repo, or take back an invitation. Always asks.',
  input: z.object({ ...base, login }).strict(), always: () => true,
  preview: (i, env) => ({ title: `Remove ${i.login} from ${env.repo}`, details: [] }),
  async run(i, env) {
    const who = (await collaborators(env.repo, env.gh)).filter(c => c.login.toLowerCase() === i.login.toLowerCase())
    if (!who.length) throw new ActionError(`${i.login} has no access to ${env.repo}.`, 'not_found')
    for (const c of who) await env.gh.call('DELETE', c.invitation ? `${path(env)}/invitations/${c.invitation}` : `${path(env)}/collaborators/${i.login}`)
    return { result: {}, summary: `Removed ${i.login}` }
  },
})

/* ── Branch protection ── */

const yes = (v: boolean) => (v ? 'Yes' : 'No')
export const rules = (p: Protection): Detail[] => [
  { label: 'Approvals needed', text: p.reviews === null ? 'No pull request needed' : String(p.reviews) }, ...(p.reviews ? [{ label: 'New commits void approvals', text: yes(p.staleReviews) }] : []),
  { label: 'Checks that must pass', text: p.checks.join(', ') || 'None' }, { label: 'Up to date with the branch', text: yes(p.upToDate) }, { label: 'Conversations resolved', text: yes(p.conversations) }, { label: 'Linear history', text: yes(p.linear) },
  { label: 'Admins too', text: yes(p.admins) }, { label: 'Force pushes', text: p.forcePush ? 'Allowed' : 'Blocked' }, { label: 'Deleting it', text: p.deletion ? 'Allowed' : 'Blocked' },
]
define({
  name: 'branch.protect', title: 'Protect a branch', description: 'Set the rules of a branch; what isn’t given stays as it is. reviews: approvals a pull request needs, 0 for a pull request without approval, null for none needed. Always asks.',
  input: z.object({
    ...base, branch: z.string().min(1), reviews: z.number().int().min(0).max(6).nullable().optional(), staleReviews: z.boolean().optional(), checks: z.array(z.string()).optional(), upToDate: z.boolean().optional(),
    conversations: z.boolean().optional(), linear: z.boolean().optional(), admins: z.boolean().optional(), forcePush: z.boolean().optional(), deletion: z.boolean().optional(),
  }).strict(),
  always: () => true,
  async preview({ projectId, branch, ...rules_ }, env) {
    const next = { ...await current(env, branch), ...given(rules_) }
    // Pinned as a whole: what is allowed is what was shown, even if the rules changed meanwhile.
    return { title: `Protect ${branch}`, details: rules(next), input: { projectId, branch, ...pinned(next) } }
  },
  async run({ projectId: _p, branch, ...rules_ }, env) {
    const was = await rawProtection(env.repo, branch, env.gh), p = { ...await current(env, branch), ...given(rules_) }
    const team = (r: RestExceptions) => ({ users: (r.users ?? []).map(u => u.login), teams: (r.teams ?? []).map(t => t.slug), apps: (r.apps ?? []).map(a => a.slug) })
    const rv = was?.required_pull_request_reviews
    const apps = new Map((was?.required_status_checks?.checks ?? []).map(c => [c.context, c.app_id]))
    // GitHub replaces every rule at once, so the ones DevFlow has no switch for are sent back as they were.
    await env.gh.call('PUT', protectionPath(env.repo, branch), {
      required_status_checks: p.checks.length || p.upToDate ? { strict: p.upToDate, checks: p.checks.map(context => ({ context, ...(apps.get(context) ? { app_id: apps.get(context) } : {}) })) } : null,
      enforce_admins: p.admins,
      required_pull_request_reviews: p.reviews === null ? null : {
        required_approving_review_count: p.reviews, dismiss_stale_reviews: p.staleReviews, require_code_owner_reviews: !!rv?.require_code_owner_reviews, require_last_push_approval: !!rv?.require_last_push_approval,
        ...(rv?.dismissal_restrictions ? { dismissal_restrictions: team(rv.dismissal_restrictions) } : {}), ...(rv?.bypass_pull_request_allowances ? { bypass_pull_request_allowances: team(rv.bypass_pull_request_allowances) } : {}),
      },
      restrictions: was?.restrictions ? team(was.restrictions) : null,
      required_linear_history: p.linear, allow_force_pushes: p.forcePush, allow_deletions: p.deletion, required_conversation_resolution: p.conversations,
      block_creations: !!was?.block_creations?.enabled, lock_branch: !!was?.lock_branch?.enabled, allow_fork_syncing: !!was?.allow_fork_syncing?.enabled,
    })
    return { result: { branch }, summary: `Protected ${branch}` }
  },
})
const given = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<Protection>
const pinned = ({ on: _on, ...p }: Protection) => p
/** A branch without rules starts from what "protected" means: no force pushes, no deleting. */
const current = async (env: Parameters<typeof path>[0], branch: string): Promise<Protection> => {
  const p = await protection(env.repo, branch, env.gh)
  return p.on ? p : { ...UNPROTECTED, forcePush: false, deletion: false }
}
define({
  name: 'branch.unprotect', title: 'Remove a branch’s rules', description: 'Take every protection rule off a branch. Always asks.',
  input: z.object({ ...base, branch: z.string().min(1) }).strict(), always: () => true,
  preview: i => ({ title: `Take the protection off ${i.branch}`, details: [] }),
  async run(i, env) { await env.gh.call('DELETE', protectionPath(env.repo, i.branch)); return { result: { branch: i.branch }, summary: `${i.branch} is no longer protected` } },
})

/* ── What workflows are given ── */

const varName = z.string().regex(/^(?!GITHUB_)[A-Z_][A-Z0-9_]*$/i, 'Letters, digits and _, not starting with a digit or GITHUB_')
define({
  name: 'variable.set', title: 'Set an Actions variable', description: 'Add or change an Actions variable. Anyone who can write to the repo can read it: never put a secret in one.',
  input: z.object({ ...base, name: varName, value: z.string().min(1) }).strict(),
  preview: i => ({ title: `Set the variable ${i.name}`, details: [{ label: 'Value', text: i.value, code: true }] }),
  async run(i, env) {
    const at = `${path(env)}/actions/variables`
    if (await env.gh.call('GET', `${at}/${i.name}`, undefined, [404])) await env.gh.call('PATCH', `${at}/${i.name}`, { name: i.name, value: i.value })
    else await env.gh.call('POST', at, { name: i.name, value: i.value })
    return { result: { name: i.name }, summary: `Set ${i.name}` }
  },
})
define({
  name: 'variable.delete', title: 'Delete a variable or secret', description: 'Delete an Actions variable, or a secret (secret: true). Workflows that use it get nothing. Always asks.',
  input: z.object({ ...base, name: varName, secret: z.boolean().default(false) }).strict(), always: () => true,
  preview: i => ({ title: `Delete the ${i.secret ? 'secret' : 'variable'} ${i.name}`, details: [] }),
  async run(i, env) { await env.gh.call('DELETE', `${path(env)}/actions/${i.secret ? 'secrets' : 'variables'}/${i.name}`); return { result: {}, summary: `Deleted ${i.name}` } },
})

/* ── Auto-merge ── */

define({
  name: 'pr.automerge', title: 'Merge when ready', description: 'Have GitHub merge a pull request by itself once its reviews and checks pass, or take that back (on: false). Always asks.',
  input: z.object({ ...base, number: num, on: z.boolean().default(true), method: z.enum(['merge', 'squash', 'rebase']).default('squash') }).strict(), always: () => true,
  preview: (i, env) => ({ title: i.on ? `Merge ${issueName(i.number, env)} as soon as it is ready` : `Don’t merge ${issueName(i.number, env)} by itself`, details: i.on ? text('How', { merge: 'Merge commit', squash: 'Squash into one commit', rebase: 'Rebase' }[i.method]) : [] }),
  async run(i, env) {
    const id = (await env.gh.call<RestPull>('GET', `${path(env)}/pulls/${i.number}`))!.node_id
    await env.gh.graphql(i.on ? 'mutation($id:ID!,$method:PullRequestMergeMethod!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:$method}){pullRequest{number}}}' : 'mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){pullRequest{number}}}',
      { id, ...(i.on ? { method: i.method.toUpperCase() } : {}) })
    return { result: { number: i.number }, summary: i.on ? `#${i.number} merges once it is ready` : `#${i.number} waits for you to merge it` }
  },
})
