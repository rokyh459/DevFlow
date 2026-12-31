import { z } from 'zod'
import { REPO_NAME } from '../model/schemas'
import { getSkillsPrefs, SKILLS_KEY } from '../skills/prefs'
import { ActionError, defineAction } from './registry'

/** Which repos skills come from. Only the person connects one: a skill is instructions their agents will follow. */

defineAction({
  name: 'skills.connect', title: 'Connect a skills repo', internal: true, description: 'Its skills can be read and added to projects. For one that is connected: takes them from another branch.',
  input: z.object({ repo: z.string().regex(REPO_NAME, 'Use owner/name'), branch: z.string().trim().min(1).nullable().default(null) }).strict(),
  async run(ctx, { repo, branch }) {
    const { repos } = await getSkillsPrefs(), key = repo.toLowerCase(), was = repos[key]
    if (was?.connected && was.branch === branch) throw new ActionError(`${repo} is already connected.`, 'conflict')
    await ctx.put('kv', SKILLS_KEY, { key: SKILLS_KEY, value: { repos: { ...repos, [key]: { fullName: repo, branch, connected: true } } } })
    return { result: { repo }, summary: !was?.connected ? `Connected the skills repo ${repo}` : branch ? `Skills of ${repo} now come from the branch ${branch}` : `Skills of ${repo} now come from its default branch` }
  },
})
defineAction({
  name: 'skills.disconnect', title: 'Disconnect a skills repo', internal: true, description: 'The repo and the copies in projects stay as they are.',
  input: z.object({ repo: z.string() }).strict(),
  async run(ctx, { repo }) {
    const { repos } = await getSkillsPrefs(), key = repo.toLowerCase(), was = repos[key]
    if (!was?.connected) throw new ActionError(`${repo} isn’t connected.`, 'not_found')
    await ctx.put('kv', SKILLS_KEY, { key: SKILLS_KEY, value: { repos: { ...repos, [key]: { ...was, connected: false } } } })
    return { result: { repo: was.fullName }, summary: `Disconnected the skills repo ${was.fullName}` }
  },
})
