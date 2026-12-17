import { z } from 'zod'
import { db } from '../../database/db'
import { emitChange } from '../events'
import { github, type GitHub } from '../github/client'
import * as account from '../github/account'
import { newId, nowIso } from '../model/ids'
import { REPO_NAME } from '../model/schemas'
import { ActionError, formatIssues } from './registry'
import { addGateSource, type GateItem } from './repoActions'
import { text, type Detail } from './github/kit'

/** Changes to the person's own GitHub account. They belong to no project, and go through the same gate as repo changes. */

export interface AccountActionDef<I = any> {
  name: string; title: string; description: string; input: z.ZodType<I>
  /** Ask an agent every time, even when this kind was allowed for an hour. */
  always: (i: I) => boolean
  preview(i: I): { title: string; details: Detail[] }
  run(i: I, gh: GitHub): Promise<{ result: unknown; summary: string }>
}
const defs = new Map<string, AccountActionDef>()
const define = <I>(d: Omit<AccountActionDef<I>, 'always'> & { always?: (i: I) => boolean }) => { defs.set(d.name, { always: () => false, ...d } as AccountActionDef) }
export const listAccountActions = () => [...defs.values()]

const repoName = z.string().regex(REPO_NAME, 'Use owner/name').refine(r => !r.split('/').some(x => /^\.+$/.test(x)), 'Use owner/name')
const login = z.string().regex(/^[a-z\d](?:[a-z\d-]{0,38})$/i, 'That isn’t a GitHub login')
const webUrl = z.string().trim().url().refine(u => /^https?:/i.test(u), 'Use an address that starts with https://')
const onOff = (v: boolean) => (v ? 'On' : 'Off')
/** A changed text in the preview: cleared ones are said too. */
const now = (label: string, v: string | undefined): Detail[] => (v === undefined ? [] : [{ label, text: v || 'Removed' }])
const given = (i: object, but: string[] = []) => Object.entries(i).some(([k, v]) => v !== undefined && !but.includes(k))

define({
  name: 'account.profile.edit', title: 'Edit your profile', description: 'Change the person’s public GitHub profile: name, bio, company, location, website, X username, available for hire. Empty text removes it. Always asks.',
  input: z.object({ name: z.string().max(255).optional(), bio: z.string().max(160).optional(), company: z.string().max(255).optional(), location: z.string().max(255).optional(), blog: z.string().max(255).optional(), twitter: z.string().max(15).optional(), hireable: z.boolean().optional() }).strict(),
  always: () => true,
  preview(i) {
    if (!given(i)) throw new ActionError('Say what to change.')
    return { title: 'Edit your GitHub profile', details: [...now('Name', i.name), ...now('Bio', i.bio), ...now('Company', i.company), ...now('Location', i.location), ...now('Website', i.blog), ...now('X username', i.twitter), ...(i.hireable === undefined ? [] : [{ label: 'Available for hire', text: onOff(i.hireable) }])] }
  },
  async run({ twitter, ...i }, gh) {
    await gh.call('PATCH', '/user', { ...i, ...(twitter !== undefined ? { twitter_username: twitter || null } : {}) })
    return { result: {}, summary: 'Saved your profile' }
  },
})

const SET_STATUS = 'mutation($input:ChangeUserStatusInput!){changeUserStatus(input:$input){status{message}}}'
define({
  name: 'account.status.set', title: 'Set your status', description: 'Set the status on the person’s GitHub profile: an emoji, a message, whether they are busy, when it ends. Nothing given clears it.',
  input: z.object({ emoji: z.string().max(60).optional(), message: z.string().max(80).optional(), busy: z.boolean().default(false), expiresAt: z.string().datetime({ offset: true }).optional() }).strict(),
  preview: i => ({ title: i.emoji || i.message || i.busy ? 'Set your GitHub status' : 'Clear your GitHub status', details: [...text('Status', [i.emoji, i.message].filter(Boolean).join(' ')), ...(i.busy ? [{ label: 'Busy', text: 'Yes' }] : []), ...text('Until', i.expiresAt)] }),
  async run(i, gh) {
    await gh.graphql(SET_STATUS, { input: { emoji: i.emoji || null, message: i.message || null, limitedAvailability: i.busy, expiresAt: i.expiresAt ?? null } })
    return { result: {}, summary: i.emoji || i.message || i.busy ? 'Set your status' : 'Cleared your status' }
  },
})

define({
  name: 'account.social.edit', title: 'Change profile links', description: 'Add or remove social links on the person’s GitHub profile (at most four). Always asks.',
  input: z.object({ add: z.array(webUrl).max(4).default([]), remove: z.array(z.string()).max(4).default([]) }).strict(),
  always: () => true,
  preview(i) {
    if (!i.add.length && !i.remove.length) throw new ActionError('Give a link to add or remove.')
    return { title: 'Change the links on your GitHub profile', details: [...text('Add', i.add.join('\n')), ...text('Remove', i.remove.join('\n'))] }
  },
  async run(i, gh) {
    // Removed first: there is room for only four.
    if (i.remove.length) await gh.call('DELETE', '/user/social_accounts', { account_urls: i.remove })
    if (i.add.length) await gh.call('POST', '/user/social_accounts', { account_urls: i.add })
    return { result: {}, summary: 'Changed your profile links' }
  },
})

define({
  name: 'account.email.visibility', title: 'Show or hide your email', description: 'Show the person’s primary email on their public profile, or keep it private. Always asks.',
  input: z.object({ visibility: z.enum(['public', 'private']) }).strict(), always: () => true,
  preview: i => ({ title: i.visibility === 'public' ? 'Show your primary email to everyone' : 'Keep your primary email private', details: [] }),
  async run(i, gh) { await gh.call('PATCH', '/user/email/visibility', i); return { result: {}, summary: i.visibility === 'public' ? 'Your email can be public now' : 'Your email is private now' } },
})

define({
  name: 'account.star', title: 'Star a repo', description: 'Star a repo (owner/name), or take the star away (on: false).',
  input: z.object({ repo: repoName, on: z.boolean().default(true) }).strict(),
  preview: i => ({ title: `${i.on ? 'Star' : 'Unstar'} ${i.repo}`, details: [] }),
  async run(i, gh) { await gh.call(i.on ? 'PUT' : 'DELETE', `/user/starred/${i.repo}`); return { result: {}, summary: `${i.on ? 'Starred' : 'Unstarred'} ${i.repo}` } },
})
define({
  name: 'account.follow', title: 'Follow someone', description: 'Follow someone on GitHub by login, or stop following them (on: false).',
  input: z.object({ login, on: z.boolean().default(true) }).strict(),
  preview: i => ({ title: `${i.on ? 'Follow' : 'Unfollow'} ${i.login}`, details: [] }),
  async run(i, gh) { await gh.call(i.on ? 'PUT' : 'DELETE', `/user/following/${i.login}`); return { result: {}, summary: `${i.on ? 'Following' : 'No longer following'} ${i.login}` } },
})

define({
  name: 'account.repo.create', title: 'Create a repo', description: 'Create a repo on the person’s account, private unless told otherwise. For a DevFlow project use repo.create, which also connects it. Always asks.',
  input: z.object({ name: z.string().regex(/^[\w.-]{1,100}$/, 'Letters, digits, - _ and . only'), description: z.string().max(350).default(''), private: z.boolean().default(true), readme: z.boolean().default(true) }).strict(),
  always: () => true,
  preview: i => ({ title: `Create the ${i.private ? 'private' : 'public'} repo ${i.name}`, details: text('Description', i.description) }),
  async run(i, gh) {
    const r = await gh.createRepo(i.name, { private: i.private, description: i.description, init: i.readme })
    return { result: { repo: r.fullName, url: `https://github.com/${r.fullName}` }, summary: `Created ${r.fullName}` }
  },
})

const REPO_FLAGS = { private: 'private', archived: 'archived', issuesOn: 'has_issues', wikiOn: 'has_wiki', projectsOn: 'has_projects', discussionsOn: 'has_discussions', deleteMerged: 'delete_branch_on_merge' } as const
const FLAG_NAMES: Record<keyof typeof REPO_FLAGS, string> = { private: 'Private', archived: 'Archived', issuesOn: 'Issues', wikiOn: 'Wiki', projectsOn: 'Projects', discussionsOn: 'Discussions', deleteMerged: 'Delete branches once merged' }
define({
  name: 'account.repo.edit', title: 'Change a repo’s settings', description: 'Change the settings of a repo the person administers: description, website, topics, private, archived, issues, wiki, projects, discussions, deleting merged branches. Always asks.',
  input: z.object({
    repo: repoName, description: z.string().max(350).optional(), homepage: z.string().max(255).optional(),
    topics: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,49}$/, 'Topics are lower case letters, digits and -')).max(20).optional(),
    private: z.boolean().optional(), archived: z.boolean().optional(), issuesOn: z.boolean().optional(), wikiOn: z.boolean().optional(), projectsOn: z.boolean().optional(), discussionsOn: z.boolean().optional(), deleteMerged: z.boolean().optional(),
  }).strict(),
  always: () => true,
  preview(i) {
    if (!given(i, ['repo'])) throw new ActionError('Say what to change.')
    const flags = (Object.keys(REPO_FLAGS) as (keyof typeof REPO_FLAGS)[]).filter(k => i[k] !== undefined)
    return { title: i.private === false ? `Change ${i.repo}, and make it public` : `Change the settings of ${i.repo}`, details: [...now('Description', i.description), ...now('Website', i.homepage), ...now('Topics', i.topics?.join(', ')), ...flags.map(k => ({ label: FLAG_NAMES[k], text: onOff(i[k]!) }))] }
  },
  async run(i, gh) {
    const at = `/repos/${i.repo}`
    const fields: Record<string, unknown> = { ...(i.description !== undefined ? { description: i.description } : {}), ...(i.homepage !== undefined ? { homepage: i.homepage } : {}) }
    for (const [k, name] of Object.entries(REPO_FLAGS)) { const v = i[k as keyof typeof REPO_FLAGS]; if (v !== undefined) fields[name] = v }
    const { archived, ...rest } = fields
    // An archived repo takes no other change: open it first, close it last.
    if (archived === false) await gh.call('PATCH', at, { archived })
    if (i.topics) await gh.call('PUT', `${at}/topics`, { names: i.topics })
    if (Object.keys(rest).length) await gh.call('PATCH', at, rest)
    if (archived === true) await gh.call('PATCH', at, { archived })
    return { result: { repo: i.repo }, summary: `Changed the settings of ${i.repo}` }
  },
})

const fileName = z.string().trim().min(1).max(255).refine(n => !n.includes('/'), 'A gist has no folders')
define({
  name: 'account.gist.create', title: 'Create a gist', description: 'Create a gist from one or more files. Secret unless public is true; anyone with the link can read a secret one. A public one always asks.',
  input: z.object({ description: z.string().max(256).default(''), public: z.boolean().default(false), files: z.array(z.object({ name: fileName, content: z.string().min(1) }).strict()).min(1).max(20) }).strict(),
  always: i => i.public,
  preview: i => ({ title: `Create a ${i.public ? 'public' : 'secret'} gist`, details: [...text('Description', i.description), ...i.files.map(f => ({ label: f.name, text: f.content, code: true }))] }),
  async run(i, gh) {
    const r = (await gh.call('POST', '/gists', { description: i.description, public: i.public, files: Object.fromEntries(i.files.map(f => [f.name, { content: f.content }])) }))!
    return { result: { id: r.id, url: r.html_url }, summary: `Created a ${i.public ? 'public' : 'secret'} gist` }
  },
})
define({
  name: 'account.gist.edit', title: 'Edit a gist', description: 'Change a gist’s description or files: content replaces a file or adds it, rename gives it a new name, content null deletes it. Always asks.',
  input: z.object({ id: z.string().regex(/^[\w-]+$/), description: z.string().max(256).optional(), files: z.array(z.object({ name: fileName, rename: fileName.optional(), content: z.string().min(1).nullable().optional() }).strict()).max(20).default([]) }).strict(),
  always: () => true,
  preview(i) {
    if (i.description === undefined && !i.files.length) throw new ActionError('Say what to change.')
    return { title: 'Edit a gist', details: [...now('Description', i.description), ...i.files.map(f => ({ label: f.content === null ? `Delete ${f.name}` : f.rename ? `${f.name} → ${f.rename}` : f.name, text: f.content ?? (f.content === null ? 'This file is deleted.' : 'Only its name changes.'), code: typeof f.content === 'string' }))] }
  },
  async run(i, gh) {
    const files = Object.fromEntries(i.files.map(f => [f.name, f.content === null ? null : { ...(f.content !== undefined ? { content: f.content } : {}), ...(f.rename ? { filename: f.rename } : {}) }]))
    await gh.call('PATCH', `/gists/${i.id}`, { ...(i.description !== undefined ? { description: i.description } : {}), ...(i.files.length ? { files } : {}) })
    return { result: { id: i.id }, summary: 'Saved the gist' }
  },
})
define({
  name: 'account.gist.delete', title: 'Delete a gist', description: 'Delete a gist for good. Always asks.',
  input: z.object({ id: z.string().regex(/^[\w-]+$/) }).strict(), always: () => true,
  preview: i => ({ title: 'Delete a gist', details: [{ label: 'Gist', text: `https://gist.github.com/${i.id}` }] }),
  async run(i, gh) { await gh.call('DELETE', `/gists/${i.id}`); return { result: {}, summary: 'Deleted the gist' } },
})

addGateSource({
  owns: name => defs.has(name),
  names: () => [...defs.keys()],
  async prepare(name, raw, via, actor): Promise<GateItem> {
    const def = defs.get(name)!
    const parsed = def.input.safeParse(raw ?? {})
    if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
    const { title, details } = def.preview(parsed.data)
    return {
      name, input: parsed.data, title, details, always: def.always(parsed.data), projectId: null, scope: 'Your GitHub account',
      async perform() {
        const out = await def.run(parsed.data, await github())
        await db.activity.put({ id: newId(), at: nowIso(), actor, via, action: `github:${name}`, summary: `${out.summary} on GitHub`, projectId: null, targets: [] })
        emitChange('activity')
        return out
      },
    }
  },
})

/** What an agent can read of the account. Emails stay out: nothing it does needs them. */
export const ACCOUNT_READS = ['profile', 'repos', 'stars', 'gists', 'gist', 'projects', 'packages', 'orgs', 'followers', 'following'] as const
export async function readAccount(what: typeof ACCOUNT_READS[number], at: { id?: string; find?: string; limit: number; page: number }) {
  if (what === 'profile') return account.profile()
  if (what === 'gist') { if (!at.id) throw new ActionError('Give the gist’s id.'); return account.gist(at.id) }
  const all: object[] = what === 'stars' ? (await account.stars(at.page)).items
    : await { repos: account.repos, gists: account.gists, projects: account.boards, packages: account.packages, orgs: account.orgs, followers: account.followers, following: account.following }[what]()
  const words = at.find?.toLowerCase()
  const found = words ? all.filter(x => JSON.stringify(x).toLowerCase().includes(words)) : all
  return { total: found.length, items: found.slice(0, at.limit) }
}
