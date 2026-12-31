import { z } from 'zod'
import type { RestMerge, RestPull } from '../../github/wire/work'
import { ActionError } from '../registry'
import { base, defaultBranch, define, linkTask, num, ownTask, path, text } from '../github/kit'

define({
  name: 'pr.open', title: 'Open a pull request', description: 'Open a pull request. Mention the task’s key in the title, or pass taskId to link it. Can ask for reviews and set assignees and labels at once.',
  input: z.object({ ...base, title: z.string().trim().min(1), body: z.string().default(''), head: z.string().min(1).describe('Branch with the changes'), base: z.string().optional(), draft: z.boolean().default(false), reviewers: z.array(z.string()).default([]), assignees: z.array(z.string()).default([]), labels: z.array(z.string()).default([]), taskId: z.string().optional() }).strict(),
  async preview(i, env) {
    await ownTask(i.taskId, env)
    return { title: `Open a ${i.draft ? 'draft ' : ''}pull request: ${i.title}`, details: [{ label: 'Branches', text: `${i.head} → ${i.base ?? await defaultBranch(env)}` }, ...text('Text', i.body), ...text('Reviewers', i.reviewers.join(', ')), ...text('Assignees', i.assignees.join(', ')), ...text('Labels', i.labels.join(', '))] }
  },
  async run(i, env) {
    const r = (await env.gh.call<RestPull>('POST', `${path(env)}/pulls`, { title: i.title, body: i.body, head: i.head, base: i.base ?? await defaultBranch(env), draft: i.draft }))!
    await linkTask(env, i.taskId, 'pr', String(r.number))
    // It's open by now: when one of these fails, say so rather than fail the whole thing (and open it twice).
    const failed: string[] = []
    const also = async (what: string, go: () => Promise<unknown>) => { try { await go() } catch (e) { failed.push(`${what} (${(e as Error).message})`) } }
    if (i.reviewers.length) await also('reviewers', () => env.gh.call('POST', `${path(env)}/pulls/${r.number}/requested_reviewers`, { reviewers: i.reviewers }))
    if (i.assignees.length || i.labels.length) await also('assignees and labels', () => env.gh.call('PATCH', `${path(env)}/issues/${r.number}`, { ...(i.assignees.length ? { assignees: i.assignees } : {}), ...(i.labels.length ? { labels: i.labels } : {}) }))
    return { result: { number: r.number, url: r.html_url, ...(failed.length ? { failed } : {}) }, summary: `Opened PR #${r.number} “${i.title}”${failed.length ? `, but not its ${failed.join(' and ')}` : ''}` }
  },
})
define({
  name: 'pr.merge', title: 'Merge a pull request', description: 'Merge a pull request. Always asks, and only merges the commit that was shown.',
  input: z.object({ ...base, number: num, method: z.enum(['merge', 'squash', 'rebase']).default('squash'), sha: z.string().optional().describe('Head commit you reviewed; filled in for you') }).strict(),
  always: () => true,
  async preview(i, env) {
    const p = (await env.gh.call<RestPull>('GET', `${path(env)}/pulls/${i.number}`))!
    if (p.state !== 'open') throw new ActionError(`PR #${i.number} is ${p.merged ? 'already merged' : 'closed'}.`, 'conflict')
    if (i.sha && i.sha !== p.head.sha) throw new ActionError(`PR #${i.number} has new commits since you reviewed it.`, 'conflict')
    const checks = env.snap?.pulls.find(x => x.number === i.number && x.headSha === p.head.sha)?.checks
    return {
      title: `Merge PR #${i.number} “${p.title}” into ${p.base.ref}`,
      details: [
        { label: 'How', text: { merge: 'Merge commit', squash: 'Squash into one commit', rebase: 'Rebase' }[i.method] },
        { label: 'Changes', text: `${p.changed_files} files, +${p.additions} −${p.deletions}, up to commit ${p.head.sha.slice(0, 7)}` },
        ...text('Checks', checks), ...(p.mergeable === false ? [{ label: 'Conflicts', text: 'GitHub says this can’t be merged without resolving conflicts.' }] : []),
      ],
      input: { ...i, sha: p.head.sha },
    }
  },
  async run(i, env) {
    const r = (await env.gh.call<RestMerge>('PUT', `${path(env)}/pulls/${i.number}/merge`, { merge_method: i.method, sha: i.sha }))!
    return { result: { merged: r.merged, sha: r.sha }, summary: `Merged PR #${i.number}` }
  },
})
