import { z } from 'zod'
import { splitRepo } from '../../github/types'
import type { RestPull } from '../../github/wire/work'
import { filesOf, planAdd, planRemove, planUpdate, repoCopies, type Planned } from '../../skills/copies'
import { DOCS } from '../../skills/layout'
import { findSkill, loadLibraries } from '../../skills/library'
import { base, defaultBranch, define, makeBranch, path, type Detail, type Env } from './kit'

/** Skills in a project's repo: each change is a branch and a pull request. (An agent in the project's folder writes there itself, with skill_project.) */

const today = () => new Date().toISOString().slice(0, 10)
const names = z.array(z.string().trim().min(1)).min(1).max(20)
export const listed = (all: string[]) => (all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const skillsOf = (all: string[]) => `the ${listed(all)} skill${all.length === 1 ? '' : 's'}`
/** Each a different one, however it was written. */
const unique = <T>(list: T[], key: (item: T) => string) => [...new Map(list.map(x => [key(x), x])).values()]

/** The files of the skills word for word, as they are what agents will follow. The tables and pointers follow from them. */
async function shown(plan: Planned, env: Env): Promise<Detail[]> {
  const files = await filesOf(env.gh, { writes: plan.change.writes.filter(w => 'from' in w), deletes: plan.change.deletes })
  return files.map(f => f.content === null ? { label: `Delete ${f.path}`, text: 'This file is deleted.' }
    : f.binary ? { label: f.path, text: `${Math.round(f.content.length * 0.75)} bytes, not text` } : { label: `${f.path}${f.mode === '100755' ? ' (can be run)' : ''}`, text: f.content, code: true })
}

async function openPull(env: Env, plan: Planned, verb: 'Add' | 'Update' | 'Remove', body: string) {
  const all = plan.done.map(d => d.skill), title = `${verb} ${skillsOf(all)}`
  const files = await filesOf(env.gh, plan.change)
  const branch = `skills/${verb.toLowerCase()}-${all.length < 4 ? all.join('-') : `${all.length}-skills`}-${Date.now().toString(36)}`
  const head = await makeBranch(env, branch)
  await env.gh.commit(splitRepo(env.repo), branch, head, files, `docs: ${verb.toLowerCase()} ${skillsOf(all)}`)
  const r = (await env.gh.call<RestPull>('POST', `${path(env)}/pulls`, { title, body, head: branch, base: await defaultBranch(env) }))!
  return { result: { number: r.number, url: r.html_url, skills: all, ...(plan.skipped.length ? { skipped: plan.skipped } : {}) }, summary: `Opened PR #${r.number}: ${title.toLowerCase()}` }
}
const state = async (env: Env) => (await repoCopies(env.gh, env.repo, await defaultBranch(env))).state

const planOfAdd = async (skills: string[], env: Env) => {
  const found = unique(await Promise.all(skills.map(s => findSkill(s, env.gh))), f => f.skill.name)
  return { found, plan: await planAdd(env.gh, await state(env), found, today()) }
}
define({
  name: 'skill.add', title: 'Add skills to a project', description: 'Put skills of the connected skills repos (name, or owner/repo:name) into the project’s repo, through a pull request. In the project’s own folder use skill_project instead.',
  input: z.object({ ...base, skills: names }).strict(),
  async preview(i, env) {
    const { found, plan } = await planOfAdd(i.skills, env)
    return {
      title: `Open a pull request that adds ${skillsOf(plan.done.map(d => d.skill))}`, input: { ...i, skills: found.map(f => f.address) },
      details: [{ label: 'From', text: found.map(f => `${f.library.repo}, commit ${f.commit.slice(0, 7)}`).filter((x, n, all) => all.indexOf(x) === n).join('\n') }, ...await shown(plan, env)],
    }
  },
  async run(i, env) {
    const { found, plan } = await planOfAdd(i.skills, env)
    return openPull(env, plan, 'Add', `${found.map(f => `- \`${f.skill.name}\` from ${f.library.repo} at ${f.commit.slice(0, 7)}`).join('\n')}\n\nThe files are in \`${DOCS}/\`.`)
  },
})

/** `name@commit` pins what a preview showed. */
const pinned = (skills: string[]) => skills.map(s => { const [name, commit] = s.split('@'); return { name, commit } })
const planOfUpdate = async (skills: string[], env: Env) => {
  const asked = pinned(skills), { libraries } = await loadLibraries(env.gh)
  return planUpdate(env.gh, await state(env), asked.map(a => a.name), today(), libraries, Object.fromEntries(asked.flatMap(a => (a.commit ? [[a.name, a.commit]] : []))))
}
const nothing = (plan: Planned) => { if (!plan.done.length) throw new Error(plan.skipped.map(s => `${s.skill}: ${s.reason}`).join(' ') || 'There is nothing to update.') }
define({
  name: 'skill.update', title: 'Update a project’s skills', description: 'Bring copied skills (all by default) in the project’s repo up to date, through a pull request. One edited in the project is left alone.',
  input: z.object({ ...base, skills: z.array(z.string().trim().min(1)).max(50).default([]) }).strict(),
  async preview(i, env) {
    const plan = await planOfUpdate(i.skills, env)
    nothing(plan)
    return {
      title: `Open a pull request that updates ${skillsOf(plan.done.map(d => d.skill))}`, input: { ...i, skills: plan.done.map(d => `${d.skill}@${d.to}`) },
      details: [{ label: 'Commits', text: plan.done.map(d => `${d.skill}: ${d.from!.slice(0, 7)} → ${d.to!.slice(0, 7)}`).join('\n') }, ...await shown(plan, env)],
    }
  },
  async run(i, env) {
    const plan = await planOfUpdate(i.skills, env)
    nothing(plan)
    return openPull(env, plan, 'Update', plan.done.map(d => `- \`${d.skill}\`: ${d.from!.slice(0, 7)} → ${d.to!.slice(0, 7)}`).join('\n'))
  },
})

const planOfRemove = async (skills: string[], env: Env) => planRemove(env.gh, await state(env), unique(skills, s => s), (await loadLibraries(env.gh)).libraries)
define({
  name: 'skill.remove', title: 'Remove skills from a project', description: 'Take copied skills out of the project’s repo, through a pull request.',
  input: z.object({ ...base, skills: names }).strict(),
  async preview(i, env) {
    const plan = await planOfRemove(i.skills, env)
    return { title: `Open a pull request that removes ${skillsOf(plan.done.map(d => d.skill))}`, details: await shown(plan, env) }
  },
  async run(i, env) { return openPull(env, await planOfRemove(i.skills, env), 'Remove', `Takes ${skillsOf(i.skills)} out of \`${DOCS}/\`, with the pointers to ${i.skills.length === 1 ? 'it' : 'them'}.`) },
})
