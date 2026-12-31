import { z } from 'zod'
import type { RestRelease } from '../../github/wire/code'
import { ActionError } from '../registry'
import { base, define, path, text } from './kit'

const fields = {
  name: z.string().optional(), body: z.string().optional(), draft: z.boolean().optional(), prerelease: z.boolean().optional(),
  latest: z.boolean().optional().describe('Make it the latest release (default: GitHub decides by date and version)'),
}
const payload = (i: { name?: string; body?: string; draft?: boolean; prerelease?: boolean; latest?: boolean }) => ({
  name: i.name, body: i.body, draft: i.draft, prerelease: i.prerelease, ...(i.latest !== undefined ? { make_latest: i.latest ? 'true' : 'false' } : {}),
})
const kind = (i: { draft?: boolean; prerelease?: boolean }) => (i.draft ? 'draft ' : i.prerelease ? 'pre-' : '')

define({
  name: 'release.create', title: 'Publish a release', description: 'Publish a release on a tag (made from `target`, a branch or sha, when it doesn’t exist yet). `notes: true` lets GitHub write the notes from the merged PRs.',
  input: z.object({ ...base, tag: z.string().trim().min(1), target: z.string().optional(), notes: z.boolean().default(false), ...fields }).strict(),
  preview: (i, env) => ({
    title: `Publish ${kind(i)}release ${i.name || i.tag}`,
    details: [{ label: 'Tag', text: `${i.tag}${i.target ? ` (from ${i.target})` : ''}` }, ...text('Notes', i.body || (i.notes ? 'Written by GitHub from what was merged.' : '')), ...(env.snap?.private === false && !i.draft ? text('Visible to', 'Everyone: the repo is public.') : [])],
  }),
  async run(i, env) {
    const r = (await env.gh.call<RestRelease>('POST', `${path(env)}/releases`, { tag_name: i.tag, target_commitish: i.target, generate_release_notes: i.notes, ...payload(i) }))!
    return { result: { id: r.id, url: r.html_url }, summary: `Published ${kind(i)}release ${i.name || i.tag}` }
  },
})

define({
  name: 'release.edit', title: 'Edit a release', description: 'Change a release’s name, notes, tag, or whether it is a draft, a pre-release or the latest.',
  input: z.object({ ...base, id: z.number().int(), tag: z.string().optional(), ...fields }).strict(),
  preview(i) {
    const d = [...text('Name', i.name), ...text('Notes', i.body), ...text('Tag', i.tag), ...(i.draft !== undefined ? text('Draft', i.draft ? 'yes' : 'no, published') : []), ...(i.prerelease !== undefined ? text('Pre-release', i.prerelease ? 'yes' : 'no') : [])]
    if (!d.length && i.latest === undefined) throw new ActionError('Say what to change.')
    return { title: `Edit release ${i.name ?? i.id}`, details: d }
  },
  async run(i, env) {
    const r = (await env.gh.call<RestRelease>('PATCH', `${path(env)}/releases/${i.id}`, { tag_name: i.tag, ...payload(i) }))!
    return { result: { id: r.id, url: r.html_url }, summary: `Edited release ${r.name || r.tag_name}` }
  },
})

define({
  name: 'release.delete', title: 'Delete a release', description: 'Delete a release (its tag stays). Always asks.',
  input: z.object({ ...base, id: z.number().int(), name: z.string().optional() }).strict(),
  always: () => true,
  preview: i => ({ title: `Delete release ${i.name ?? i.id}`, details: text('Note', 'The tag stays; delete it separately if it should go too.') }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/releases/${i.id}`)
    return { result: { id: i.id }, summary: `Deleted release ${i.name ?? i.id}` }
  },
})
