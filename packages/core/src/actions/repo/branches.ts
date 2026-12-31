import { z } from 'zod'
import { splitRepo } from '../../github/types'
import { branchName } from '../../model/ids'
import { taskKey } from '../../model/plan'
import { ActionError } from '../registry'
import { base, defaultBranch, define, isDefault, linkTask, makeBranch, ownTask, path, text } from '../github/kit'

define({
  name: 'branch.create', title: 'Create a branch', description: 'Create a branch, by default from the default branch (from: another branch; sha: a commit, as to restore a deleted branch). Pass taskId to name it after a task and link it.',
  input: z.object({ ...base, name: z.string().optional(), from: z.string().optional(), sha: z.string().regex(/^[0-9a-f]{7,40}$/i).optional(), taskId: z.string().optional() }).strict(),
  async preview(i, env) {
    const task = await ownTask(i.taskId, env)
    const name = i.name ?? (task && branchName(taskKey(task, env.project), task.title))
    if (!name) throw new ActionError('Give the branch a name, or a taskId to name it after.')
    return { title: `Create branch ${name}`, details: text('From', i.sha ? `commit ${i.sha.slice(0, 7)}` : i.from ?? await defaultBranch(env)), input: { ...i, name } }
  },
  async run(i, env) {
    if (i.sha) await env.gh.call('POST', `${path(env)}/git/refs`, { ref: `refs/heads/${i.name}`, sha: i.sha })
    else await makeBranch(env, i.name!, i.from)
    await linkTask(env, i.taskId, 'branch', i.name!)
    return { result: { branch: i.name }, summary: `Created branch ${i.name}` }
  },
})
define({
  name: 'branch.delete', title: 'Delete a branch', description: 'Delete a branch. Always asks.',
  input: z.object({ ...base, name: z.string().min(1) }).strict(),
  always: () => true,
  preview(i, env) {
    if (isDefault(i.name, env)) throw new ActionError('DevFlow doesn’t delete the default branch.')
    return { title: `Delete branch ${i.name}`, details: text('Last commit', env.snap?.branches.find(b => b.name === i.name)?.message) }
  },
  async run(i, env) {
    if (i.name === await defaultBranch(env)) throw new ActionError('DevFlow doesn’t delete the default branch.')
    await env.gh.call('DELETE', `${path(env)}/git/refs/heads/${i.name.split('/').map(encodeURIComponent).join('/')}`)
    return { result: { branch: i.name }, summary: `Deleted branch ${i.name}` }
  },
})
define({
  name: 'files.commit', title: 'Commit files', description: 'Commit whole files to a branch (content null deletes one). Asks every time for the default branch and for deletions.',
  input: z.object({
    ...base, branch: z.string().min(1), message: z.string().trim().min(1),
    files: z.array(z.object({ path: z.string().min(1), content: z.string().nullable() }).strict()).min(1).max(50),
  }).strict(),
  always: (i, env) => isDefault(i.branch, env) || i.files.some(f => f.content === null),
  preview: (i, env) => ({
    title: `Commit ${i.files.length} file${i.files.length === 1 ? '' : 's'} to ${i.branch}${isDefault(i.branch, env) ? ' (the default branch)' : ''}`,
    details: [{ label: 'Message', text: i.message }, ...i.files.map(f => ({ label: f.content === null ? `Delete ${f.path}` : f.path, text: f.content ?? 'This file is deleted.', code: f.content !== null }))],
  }),
  async run(i, env) {
    const ref = splitRepo(env.repo)
    const head = await env.gh.getHead(ref, i.branch)
    if (!head) throw new ActionError(`There is no branch “${i.branch}”. Create it first.`, 'not_found')
    const next = await env.gh.commit(ref, i.branch, head, i.files, i.message)
    return { result: { sha: next.commitSha, branch: i.branch }, summary: `Committed “${i.message.split('\n')[0]}” to ${i.branch}` }
  },
})
