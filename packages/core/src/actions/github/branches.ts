import { z } from 'zod'
import { ActionError } from '../registry'
import { base, define, isDefault, path, text } from './kit'

const enc = (name: string) => name.split('/').map(encodeURIComponent).join('/')

define({
  name: 'branch.rename', title: 'Rename a branch', description: 'Rename a branch. Its open pull requests and protection move with it. Always asks for the default branch.',
  input: z.object({ ...base, name: z.string().min(1), to: z.string().trim().min(1).regex(/^[^\s~^:?*[\\]+$/, 'That isn’t a branch name') }).strict(),
  always: (i, env) => isDefault(i.name, env),
  preview: (i, env) => ({ title: `Rename branch ${i.name} to ${i.to}`, details: isDefault(i.name, env) ? text('Note', 'This is the default branch: clones elsewhere need to rename theirs too.') : [] }),
  async run(i, env) {
    await env.gh.call('POST', `${path(env)}/branches/${enc(i.name)}/rename`, { new_name: i.to })
    return { result: { branch: i.to }, summary: `Renamed branch ${i.name} to ${i.to}` }
  },
})

define({
  name: 'tag.create', title: 'Create a tag', description: 'Create a tag on a branch’s latest commit or on a commit (sha).',
  input: z.object({ ...base, name: z.string().trim().min(1).regex(/^[^\s~^:?*[\\]+$/, 'That isn’t a tag name'), from: z.string().optional(), sha: z.string().optional() }).strict(),
  async preview(i, env) {
    const sha = i.sha ?? (await env.gh.getHead({ owner: env.repo.split('/')[0], repo: env.repo.split('/')[1] }, i.from ?? env.snap?.defaultBranch ?? 'main'))?.commitSha
    if (!sha) throw new ActionError(`There is no branch “${i.from}”.`, 'not_found')
    return { title: `Create tag ${i.name}`, details: text('On', `${i.from ? `${i.from}, ` : ''}commit ${sha.slice(0, 7)}`), input: { ...i, sha } }
  },
  async run(i, env) {
    await env.gh.call('POST', `${path(env)}/git/refs`, { ref: `refs/tags/${i.name}`, sha: i.sha })
    return { result: { tag: i.name }, summary: `Created tag ${i.name}` }
  },
})

define({
  name: 'tag.delete', title: 'Delete a tag', description: 'Delete a tag (a release on it stays, as a draft). Always asks.',
  input: z.object({ ...base, name: z.string().min(1) }).strict(),
  always: () => true,
  preview: i => ({ title: `Delete tag ${i.name}`, details: [] }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/git/refs/tags/${enc(i.name)}`)
    return { result: { tag: i.name }, summary: `Deleted tag ${i.name}` }
  },
})
