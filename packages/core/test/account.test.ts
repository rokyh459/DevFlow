import { describe, expect, it } from 'vitest'
import '@devflow/core/actions/account'
import { runRepoAction, requestRepoActions, previewRepoAction } from '@devflow/core/actions/repoActions'
import * as account from '@devflow/core/github/account'
import { agentTools } from '../../../tests/support/agentTools'
import { client, ctx, db } from '../../../tests/support/helpers'

const act = (name: string, input: Record<string, unknown>) => runRepoAction(name, input, 'octo')

describe('the GitHub account', () => {
  it('reads the profile, and still shows it when GitHub refuses a part', async () => {
    ctx.gh.me.profile = { bio: 'Hi', location: 'Lisbon' }
    ctx.gh.me.status = { emoji: ':dart:', emojiHTML: '<div><g-emoji>🎯</g-emoji></div>', message: 'Busy bee', indicatesLimitedAvailability: true }
    expect(await account.profile(client())).toMatchObject({ login: 'octo', bio: 'Hi', location: 'Lisbon', followers: 2, status: { emoji: '🎯', message: 'Busy bee', busy: true } })
    const g = client()
    g.graphql = async () => { throw new Error('no') }
    expect(await account.profile(g)).toMatchObject({ login: 'octo', bio: 'Hi', pins: [], stars: null, status: undefined })
  })
  it('edits the profile, status and links', async () => {
    await act('account.profile.edit', { bio: 'New', twitter: '' })
    expect(ctx.gh.me.profile).toEqual({ bio: 'New', twitter_username: null })
    await act('account.status.set', { emoji: '🎯', message: 'Deep work' })
    expect(ctx.gh.me.status).toMatchObject({ message: 'Deep work' })
    await act('account.status.set', {})
    expect(ctx.gh.me.status).toBeNull()
    ctx.gh.me.socials = ['https://a.example']
    await act('account.social.edit', { add: ['https://b.example'], remove: ['https://a.example'] })
    expect(ctx.gh.me.socials).toEqual(['https://b.example'])
    await expect(act('account.social.edit', { add: ['javascript:alert(1)'] })).rejects.toThrow()
    await expect(act('account.profile.edit', {})).rejects.toThrow(/what to change/)
  })
  it('stars, follows and takes both back', async () => {
    await act('account.star', { repo: 'golang/go' }); await act('account.follow', { login: 'marisol-k' })
    expect((await account.stars(1, client())).items.map(r => r.fullName)).toEqual(['golang/go'])
    expect((await account.following(client())).map(p => p.login)).toEqual(['ana', 'marisol-k'])
    await act('account.star', { repo: 'golang/go', on: false }); await act('account.follow', { login: 'ana', on: false })
    expect([ctx.gh.me.starred.size, [...ctx.gh.me.following]]).toEqual([0, ['marisol-k']])
  })
  it('lists open invitations and answers the one to the repo that was named', async () => {
    const invite = (id: number, full_name: string, more = {}) => ({ id, repository: { full_name, private: true, owner: {} }, inviter: { login: 'ana' }, permissions: 'write', created_at: `2026-01-0${id}T00:00:00Z`, expired: false, ...more })
    ctx.gh.me.repoInvites = [invite(1, 'ana/shop'), invite(2, 'ana/site'), invite(3, 'ana/old', { expired: true })]
    ctx.gh.me.orgInvites = [{ state: 'pending', role: 'member', organization: { login: 'relay-labs' } }]
    expect((await account.invitations(client())).map(i => [i.kind, i.name])).toEqual([['org', 'relay-labs'], ['repo', 'ana/site'], ['repo', 'ana/shop']])
    await act('account.invitation.answer', { repo: 'Ana/Shop', accept: true }); await act('account.invitation.answer', { repo: 'ana/site', accept: false })
    expect(ctx.gh.me.repoInvites.map(i => i.id)).toEqual([3])
    expect((await account.repos(client())).map(r => r.fullName)).toContain('ana/shop')
    await expect(act('account.invitation.answer', { repo: 'ana/old', accept: true })).rejects.toThrow(/no open invitation/)
  })
  it('makes, changes and deletes a gist', async () => {
    const { result } = await act('account.gist.create', { files: [{ name: 'a.md', content: 'A' }, { name: 'b.md', content: 'B' }] }) as any
    await act('account.gist.edit', { id: result.id, description: 'Two', files: [{ name: 'a.md', rename: 'c.md' }, { name: 'b.md', content: null }, { name: 'd.md', content: 'D' }] })
    const g = await account.gist(result.id, client())
    expect([g.description, g.files.map(f => [f.name, f.content])]).toEqual(['Two', [['c.md', 'A'], ['d.md', 'D']]])
    await act('account.gist.delete', { id: result.id })
    expect(await account.gists(client())).toEqual([])
  })
  it('changes a repo’s settings, also while archiving it and back', async () => {
    ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } })
    await act('account.repo.edit', { repo: 'octo/app', description: 'An app', topics: ['cli'], wikiOn: false, archived: true })
    expect(ctx.gh.me.settings['octo/app']).toEqual({ description: 'An app', topics: ['cli'], has_wiki: false, archived: true })
    await act('account.repo.edit', { repo: 'octo/app', archived: false, description: 'Back' })
    expect(ctx.gh.me.settings['octo/app']).toMatchObject({ archived: false, description: 'Back' })
    for (const repo of ['../user', 'octo/..']) await expect(act('account.repo.edit', { repo, description: 'x' })).rejects.toThrow(/owner\/name/)
    expect((await previewRepoAction('account.repo.edit', { repo: 'octo/app', private: false })).title).toMatch(/make it public/)
  })
  it('finds organizations GitHub leaves out of its list', async () => {
    ctx.gh.me.orgs = [{ login: 'own-org' }]; ctx.gh.me.publicOrgs = [{ login: 'own-org' }, { login: 'shown-org' }]
    ctx.gh.addRepo('work-org/api', { files: { 'a.md': 'a' } }); ctx.gh.addRepo('own-org/web', { files: { 'a.md': 'a' } }); ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } })
    expect((await account.orgs(client())).map(o => [o.login, o.member, o.repos])).toEqual([['own-org', true, 1], ['shown-org', true, 0], ['work-org', false, 1]])
  })
  it('asks before an agent changes anything, and says what would change', async () => {
    const out = await requestRepoActions([{ action: 'account.profile.edit', input: { bio: 'Agent was here' } }], { agent: 'Claude', session: 's' })
    expect(out.state).toBe('waiting')
    expect(ctx.gh.me.profile).toEqual({})
    expect((await db.approvals.toArray())[0]).toMatchObject({ always: true, repo: 'Your GitHub account', items: [{ details: [{ label: 'Bio', text: 'Agent was here' }] }] })
  })
  it('lets an agent read the account, but not its emails', async () => {
    ctx.gh.addRepo('octo/app', { files: { 'a.md': 'a' } }); ctx.gh.addRepo('octo/web', { files: { 'a.md': 'a' } })
    const read = agentTools({ openPage: () => {} }).find(t => t.name === 'github_account')!
    const agent = { name: 'Claude', session: 's' } as any
    expect(await read.run({ what: 'repos', find: 'web' }, agent)).toMatchObject({ total: 1, items: [{ fullName: 'octo/web' }] })
    expect(JSON.stringify(await read.run({ what: 'profile' }, agent))).not.toContain('octo@example.com')
    await expect(read.run({ what: 'emails' }, agent)).rejects.toThrow()
  })
})
