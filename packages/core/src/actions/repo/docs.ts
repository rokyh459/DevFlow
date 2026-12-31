import { z } from 'zod'
import { db } from '../../database/db'
import { splitRepo } from '../../github/types'
import type { RestPull } from '../../github/wire/work'
import { ActionError, execute } from '../registry'
import { withKit } from '../../docs/pageKit'
import { base, defaultBranch, define, makeBranch, path, text, type Env } from '../github/kit'

define({
  name: 'doc.publish', title: 'Publish a doc to the repo', description: 'Put a DevFlow doc into the project’s repo as a file, through a new branch and a pull request.',
  input: z.object({ ...base, docId: z.string(), path: z.string().optional().describe('Where in the repo, e.g. docs/plan.md') }).strict(),
  async preview(i, env) {
    const { file, doc } = await docFile(i.docId, i.path, env)
    return {
      title: `Open a pull request that adds “${doc.title}”`, input: { ...i, path: file.path },
      details: [{ label: 'File', text: file.path }, { label: 'Contents', text: file.binary ? `${doc.file?.mime}, ${doc.file?.size} bytes` : file.content, code: true }],
    }
  },
  async run(i, env) {
    const { file, doc } = await docFile(i.docId, i.path, env)
    const branch = `docs/${file.path.split('/').pop()!.replace(/\.\w+$/, '')}-${Date.now().toString(36)}`
    const head = await makeBranch(env, branch)
    await env.gh.commit(splitRepo(env.repo), branch, head, [file], `docs: ${doc.title}`)
    const r = (await env.gh.call<RestPull>('POST', `${path(env)}/pulls`, { title: `docs: ${doc.title}`, body: `Adds \`${file.path}\`.`, head: branch, base: await defaultBranch(env) }))!
    return { result: { number: r.number, url: r.html_url, path: file.path }, summary: `Opened PR #${r.number} with “${doc.title}”` }
  },
})

async function docFile(docId: string, wanted: string | undefined, env: Env) {
  const doc = await db.docs.get(docId)
  if (!doc || doc.deletedAt || doc.projectId !== env.project.id) throw new ActionError('That doc isn’t in this project.')
  const slug = doc.title.toLowerCase().normalize('NFKD').replace(/\.\w+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doc'
  const ext = doc.format === 'file' ? /\.(\w+)$/.exec(doc.file?.name ?? '')?.[1] ?? 'bin' : doc.format === 'page' ? 'html' : doc.format
  const target = (wanted ?? `docs/${slug}.${ext}`).replace(/^\/+/, '')
  if (target.split('/').includes('..')) throw new ActionError('The path has to stay inside the repo.')
  const content = doc.format === 'file' ? (await db.files.get(docId))?.data ?? ''
    : doc.format === 'page' ? await withKit(doc.body) : `# ${doc.title}\n\n${doc.description ? `${doc.description}\n\n` : ''}${doc.body}\n`
  return { doc, file: { path: target, content, binary: doc.format === 'file' } }
}

define({
  name: 'repo.create', title: 'Create a repo for a project', description: 'Create a GitHub repo for a project that has none, and connect it. Always asks.',
  input: z.object({ ...base, name: z.string().regex(/^[\w.-]+$/, 'Letters, digits, - _ and . only'), private: z.boolean().default(true), description: z.string().default('') }).strict(),
  always: () => true,
  preview: i => ({ title: `Create the ${i.private ? 'private' : 'public'} repo ${i.name}`, details: text('Description', i.description) }),
  async run(i, env) {
    const r = await env.gh.createRepo(i.name, { private: i.private, description: i.description, init: true })
    await execute('project.update', { id: env.project.id, repo: r.fullName }, { via: env.via, actor: env.actor })
    return { result: { repo: r.fullName }, summary: `Created ${r.fullName}` }
  },
})
