import { z } from 'zod'
import { db } from '../database/db'
import { emitChange } from '../events'
import { type GitHub } from '../github/client'
import { github } from '../github/token'
import { NonFastForwardError, splitRepo, type FileWrite } from '../github/types'
import { forgetRepo } from '../github/reads'
import { newId, nowIso } from '../model/ids'
import { REPO_NAME } from '../model/schemas'
import { readHead, SKILL_NAME } from '../skills/layout'
import { libraryOf, type Library, type Skill } from '../skills/library'
import { ActionError, formatIssues, logActivity } from './registry'
import type { Detail } from './github/kit'
import { addGateSource, type GateItem } from './repoActions'

/**
 * Changes to a connected skills repo, committed to the branch it is connected with. They belong to no project, go through
 * the same gate as repo changes, and always ask an agent's person: what a skill says, every agent with it does.
 */

const repo = z.string().regex(REPO_NAME, 'Use owner/name')
const filePath = z.string().min(1).max(300).refine(p => !/^\/|\\|\0/.test(p) && !p.split('/').some(x => ['', '.', '..', '.git'].includes(x)), 'The path has to stay inside the skill’s folder')
const message = z.string().trim().min(1).max(500).optional()

const editInput = z.object({
  repo, skill: z.string(), message,
  files: z.array(z.object({
    path: filePath.describe('In the skill’s folder, e.g. SKILL.md'), content: z.string().nullable().describe('All of the file; null deletes it'),
    was: z.string().nullable().optional().describe('Filled in for you'),
  }).strict()).min(1).max(30),
}).strict()
const createInput = z.object({
  repo, name: z.string().regex(SKILL_NAME, 'Letters, digits, - _ and . only'), description: z.string().trim().min(1).max(1024).describe('What it does, then “Use when …”: agents decide by this'),
  body: z.string().default('').describe('SKILL.md after its front matter'), files: z.array(z.object({ path: filePath, content: z.string() }).strict()).max(30).default([]), message,
}).strict()

export interface SkillsRepoAction { name: string; title: string; description: string; input: z.ZodType }
interface Def<I> extends SkillsRepoAction { prepare(i: I, gh: GitHub): Promise<{ input: I; title: string; details: Detail[]; library: Library; files: FileWrite[]; message: string; summary: string; result: object }> }
const defs = new Map<string, Def<unknown>>()
const define = <I>(d: Def<I>) => { defs.set(d.name, d) }
export const listSkillsRepoActions = (): SkillsRepoAction[] => [...defs.values()]

const writable = async (name: string, gh: GitHub) => {
  const library = await libraryOf(name, gh)
  if (!library.canPush) throw new ActionError(`Your account can’t change ${library.repo}.`)
  return library
}
/** What makes a SKILL.md one that agents, and DevFlow, can read. */
export function checkHead(text: string, name: string) {
  const head = readHead(text)
  if (!head) throw new ActionError('SKILL.md has to start with its name and description between two --- lines.')
  if (head.name !== name) throw new ActionError(`SKILL.md has to keep the name ${name}; it says “${head.name}”.`)
  if (!head.description) throw new ActionError('SKILL.md needs a description: agents decide by it when to use the skill.')
}
const at = (skill: Skill, path: string) => (skill.dir ? `${skill.dir}/${path}` : path)

define<z.infer<typeof editInput>>({
  name: 'skill.edit', title: 'Edit a skill', description: 'Change, add or delete files of a skill in a connected skills repo.', input: editInput,
  async prepare(i, gh) {
    const library = await writable(i.repo, gh), skill = library.skills.find(s => s.name === i.skill)
    if (!skill) throw new ActionError(`There is no skill ${i.skill} in ${library.repo}.`, 'not_found')
    if (new Set(i.files.map(f => f.path)).size < i.files.length) throw new ActionError('Name each file once.')
    const files = i.files.map(f => {
      const now = skill.files.find(x => x.path === f.path)
      // `was` is the file that was opened, or that the person was shown: another by now means someone else changed it.
      if (f.was !== undefined && f.was !== (now?.sha ?? null)) throw new ActionError(`${f.path} was changed in ${library.repo} in the meantime. Open it again and make your change there.`, 'conflict')
      if (f.content === null && f.path === 'SKILL.md') throw new ActionError('A skill can’t be without its SKILL.md.')
      if (f.content === null && !now) throw new ActionError(`There is no ${f.path} in ${skill.name}.`, 'not_found')
      if (f.content !== null && f.path === 'SKILL.md') checkHead(f.content, skill.name)
      return { ...f, was: now?.sha ?? null, mode: now?.mode }
    })
    return {
      input: { ...i, files: files.map(({ mode: _m, ...f }) => f) }, library, title: `Edit the ${skill.name} skill in ${library.repo}`,
      details: files.map(f => ({ label: f.content === null ? `Delete ${f.path}` : `${f.was ? '' : 'New: '}${f.path}`, text: f.content ?? 'This file is deleted.', code: f.content !== null })),
      files: files.map(f => ({ path: at(skill, f.path), content: f.content, mode: f.mode })), message: i.message ?? `update the ${skill.name} skill`,
      summary: `Edited the ${skill.name} skill in ${library.repo}`, result: { skill: `${library.repo}:${skill.name}` },
    }
  },
})

/** Where a new skill goes: beside the others. */
function shelf(library: Library) {
  const count = new Map<string, number>()
  for (const s of library.skills) if (s.dir) { const up = s.dir.split('/').slice(0, -1).join('/'); count.set(up, (count.get(up) ?? 0) + 1) }
  const [most] = [...count].sort((a, b) => b[1] - a[1])
  return most ? most[0] : 'skills'
}
/** Quoted only when YAML needs it. */
const oneLine = (text: string) => { const t = text.replace(/\s+/g, ' ').trim(); return /^[\w(][^#]*$/.test(t) && !/: |:$/.test(t) ? t : JSON.stringify(t) }
export const newSkillText = (name: string, description: string, body: string) => `---\nname: ${name}\ndescription: ${oneLine(description)}\n---\n\n${body.trim() || `# ${name}\n\n## Steps\n\n1. `}\n`

define<z.infer<typeof createInput>>({
  name: 'skill.create', title: 'Create a skill', description: 'Add a new skill to a connected skills repo.', input: createInput,
  async prepare(i, gh) {
    const library = await writable(i.repo, gh)
    if (library.skills.some(s => s.name.toLowerCase() === i.name.toLowerCase())) throw new ActionError(`${library.repo} already has a skill called ${i.name}.`, 'conflict')
    if (library.skills.some(s => !s.dir)) throw new ActionError(`${library.repo} is one skill itself, so it can’t hold others.`, 'conflict')
    if (i.files.some(f => f.path.toLowerCase() === 'skill.md')) throw new ActionError('SKILL.md is made from the name, description and body.')
    const up = shelf(library), dir = up ? `${up}/${i.name}` : i.name
    const files = [{ path: 'SKILL.md', content: newSkillText(i.name, i.description, i.body) }, ...i.files]
    return {
      input: i, library, title: `Create the ${i.name} skill in ${library.repo}`, details: files.map(f => ({ label: `${dir}/${f.path}`, text: f.content, code: true })),
      files: files.map(f => ({ path: `${dir}/${f.path}`, content: f.content })), message: i.message ?? `add the ${i.name} skill`,
      summary: `Created the ${i.name} skill in ${library.repo}`, result: { skill: `${library.repo}:${i.name}` },
    }
  },
})

addGateSource({
  owns: name => defs.has(name),
  names: () => [...defs.keys()],
  async prepare(name, raw, via, actor): Promise<GateItem> {
    const def = defs.get(name)!, parsed = def.input.safeParse(raw ?? {})
    if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
    const gh = await github(), p = await def.prepare(parsed.data, gh), to = splitRepo(p.library.repo)
    return {
      name, input: p.input, title: p.title, always: true, projectId: null, scope: p.library.repo,
      details: [{ label: 'Commit', text: `“${p.message}” to ${p.library.branch}` }, ...p.details],
      async perform() {
        const head = await gh.getHead(to, p.library.branch), late = () => new ActionError(`${p.library.repo} was changed in the meantime. Try again.`, 'conflict')
        if ((head?.commitSha ?? null) !== p.library.commit) throw late()
        let commit: string
        try { commit = (await gh.commit(to, p.library.branch, head, p.files, p.message)).commitSha } catch (error) { throw error instanceof NonFastForwardError ? late() : error }
        forgetRepo(p.library.repo)
        await logActivity({ id: newId(), at: nowIso(), actor, via, action: `skills:${name}`, summary: `${p.summary} on GitHub`, projectId: null, targets: [] })
        emitChange('activity')
        return { result: { ...p.result, commit }, summary: p.summary }
      },
    }
  },
})
