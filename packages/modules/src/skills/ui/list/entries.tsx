import { base64ToBytes } from '@devflow/core/github/bytes'
import { github } from '@devflow/core/github/token'
import { splitRepo } from '@devflow/core/github/types'
import type { Copy } from '@devflow/core/skills/copies'
import { useWhen } from '@devflow/core/skills/layout'
import type { Library, Skill } from '@devflow/core/skills/library'
import type { Project } from '@devflow/core/model/schemas'
import { downloadFiles } from '@devflow/kit/downloads/downloads'
import { href } from '@devflow/kit/routing/router'
import type { TableColumn } from '@devflow/ui/DataTable'
import { copiesOf, skillPath, useSkills } from '../shared'
import { Standing } from './RepoState'

export type Data = ReturnType<typeof useSkills>
export const web = (repo: string) => `https://github.com/${repo}`

/* ── All of them ── */

/** A skill as the list has it: what the search, the filters and the order go by. */
export interface Entry { library: Library; skill: Skill; when: string; used: { project: Project; copy: Copy }[]; states: string[]; holds: string[] }
const SCRIPT = /\.(py|sh|bash|js|mjs|cjs|ts|rb|pl|ps1)$/i
export const entryOf = (library: Library, skill: Skill, data: Pick<Data, 'copies' | 'projects' | 'pull'>): Entry => {
  const used = copiesOf(data.copies, library.repo, skill.name), others = skill.files.filter(f => f.path !== 'SKILL.md')
  const states = [...new Set(used.map(u => u.copy.state as string))]
  if (data.projects.some(p => data.pull(p, skill.name))) states.push('asked')
  const holds = [others.some(f => f.mode === '100755' || SCRIPT.test(f.path)) && 'scripts', others.some(f => /\.md$/i.test(f.path)) && 'docs', !others.length && 'alone'].filter(x => x !== false)
  return { library, skill, when: useWhen(skill.description).replace(/\\\|/g, '|'), used, states: states.length ? states : ['none'], holds }
}
export const COLUMNS: TableColumn<Entry>[] = [
  { id: 'name', header: 'Name', hideable: false, cell: e => <a className="skill-link" href={href(skillPath(e.library.repo, e.skill.name))}>{e.skill.name}</a>, sortValue: e => e.skill.name },
  { id: 'about', header: 'When to use it', cell: e => <span className="skill-cell" title={e.when}>{e.when}</span>, searchValue: e => e.skill.description },
  { id: 'repo', header: 'Repo', cell: e => e.library.repo, sortValue: e => e.library.repo, searchValue: e => e.library.repo },
  { id: 'projects', header: 'Projects', cell: e => <span className="skill-facts"><Standing entry={e} /></span>, sortValue: e => e.used.length, searchValue: e => e.used.map(u => u.project.name).join(' ') },
  { id: 'files', header: 'Files', align: 'end', cell: e => e.skill.files.length, sortValue: e => e.skill.files.length },
]
export const STATES = [{ value: 'none', label: 'Not in a project' }, { value: 'current', label: 'Up to date' }, { value: 'behind', label: 'Behind' }, { value: 'edited', label: 'Edited in a project' }, { value: 'asked', label: 'PR open' }]
export const HOLDS = [{ value: 'scripts', label: 'Scripts' }, { value: 'docs', label: 'More documents' }, { value: 'alone', label: 'Only SKILL.md' }]
export const NONE: Library[] = []

/** Each skill in a folder of its name, ready to put where an agent looks for skills. */
export const saveSkills = (library: Library, skills: Skill[]) => downloadFiles(skills.length === 1 ? skills[0].name : library.repo.split('/')[1], () => skills.flatMap(s => s.files.map(f => ({
  path: `${s.name}/${f.path}`, size: f.size ?? 0, read: async () => base64ToBytes(await (await github()).getBlob(splitRepo(library.repo), f.sha, true)),
}))), { zip: true })

/** Skills of one repo or of several. */
export const saveEntries = async (some: Entry[]) => {
  let ok = true
  for (const library of new Set(some.map(e => e.library))) ok = await saveSkills(library, some.filter(e => e.library === library).map(e => e.skill)) && ok
  return ok
}
