import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { create } from 'zustand'
import { db } from '@devflow/core/database/db'
import '@devflow/core/actions/skillsRepo' // what the forms here run
import { refreshRepo } from '@devflow/core/github/automation'
import { github } from '@devflow/core/github/token'
import { splitRepo } from '@devflow/core/github/types'
import type { Pull } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { copiesIn, repoCopies, type Copy } from '@devflow/core/skills/copies'
import { cachedLibrary, eachOf, loadLibraries, type Library, type Skill } from '@devflow/core/skills/library'
import { connectedRepos } from '@devflow/core/skills/prefs'
import { useProjects } from '@devflow/kit/data/hooks'
import { useGhosted } from '@devflow/ui'

export const skillPath = (repo: string, name: string) => `skills/${repo}/${encodeURIComponent(name)}`

/** What the Skills pages show, read from GitHub: goes up when something was changed there, or to look again. */
const useVersion = create<{ n: number }>(() => ({ n: 0 }))
export const readAgain = () => useVersion.setState(s => ({ n: s.n + 1 }))
/** The person asks for it: what is known of the projects' pull requests is read again too, since one can be merged on GitHub. */
export const reload = async (projects: Project[]) => { readAgain(); await Promise.allSettled(projects.map(p => refreshRepo(p))) }

/** An open pull request that changes a project's skills, and whether this account can merge it. */
export type SkillPull = Pull & { canPush: boolean }

/** An answer that stays on screen while it is read again. */
function useFresh<T>(key: string | null, load: () => Promise<T>, before?: () => Promise<T | null>) {
  const n = useVersion(s => s.n), fn = useRef({ load, before })
  fn.current = { load, before }
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string; busy: boolean }>({ key: null, busy: false })
  useEffect(() => {
    if (key === null) return
    let live = true
    const set = (next: { data?: T; error?: string; busy: boolean }) => { if (live) setState(s => ({ key, ...(s.key === key ? { data: s.data } : {}), ...next })) }
    let done = false
    set({ busy: true })
    fn.current.before?.().then(data => { if (data && !done) set({ data, busy: true }) }, () => {})
    fn.current.load().then(data => { done = true; set({ data, busy: false }) }, e => { done = true; set({ error: (e as Error).message, busy: false }) })
    return () => { live = false }
  }, [key, n])
  return state.key === key ? state : { key, busy: key !== null, data: undefined, error: undefined }
}

/** A repo's branches, once one is named. Null while they are read; none when that fails, so the one in use can still show. */
export function useBranches(repo: string | null) {
  const [got, setGot] = useState<{ repo: string; branches: string[] } | null>(null), ghosted = useGhosted()
  useEffect(() => {
    if (!repo || ghosted) return
    let live = true
    const set = (branches: string[]) => { if (live) setGot({ repo, branches }) }
    github().then(gh => gh.listBranches(splitRepo(repo))).then(set, () => set([]))
    return () => { live = false }
  }, [repo, ghosted])
  return got && got.repo === repo ? got.branches : null
}

export interface Shelf { libraries: Library[]; errors: { repo: string; error: string }[] }
export interface ProjectCopies { project: Project; copies: Copy[]; error?: string }

const NO_PULL = (): SkillPull | undefined => undefined, NO_PULLS = (): SkillPull[] => []

export function useSkills() {
  const repos = useLiveQuery(connectedRepos, [])
  const key = repos && repos.map(r => `${r.fullName}@${r.branch ?? ''}`).join('|')
  const shelf = useFresh<Shelf>(key || null, () => loadLibraries(), async () => {
    const known = await Promise.all(repos!.map(r => cachedLibrary(r.fullName, r.branch)))
    return known.every(l => l) ? { libraries: known as Library[], errors: [] } : null
  })
  const projects = useProjects()?.filter(p => p.repo && !p.deletedAt), libraries = shelf.data?.libraries
  // Copies are told by the commits of both sides, so they are looked at once the skills are in.
  const commits = libraries?.map(l => `${l.repo}@${l.commit}`).join('|')
  const copies = useFresh<ProjectCopies[]>(projects && libraries ? `${projects.map(p => `${p.id}:${p.repo}`).join('|')}#${commits}` : null, async () => {
    const gh = await github()
    return eachOf(projects!, async (project): Promise<ProjectCopies> => {
      try { return { project, copies: await copiesIn(gh, (await repoCopies(gh, project.repo!)).state, libraries!) } } catch (e) { return { project, copies: [], error: (e as Error).message } }
    }, 4)
  })
  const pulls = useLiveQuery(async () => {
    const all = new Map((await db.repoCache.toArray()).map(s => [s.repo.toLowerCase(), s.pulls.filter(p => p.state === 'open' && p.head.startsWith('skills/')).map((p): SkillPull => ({ ...p, canPush: s.canPush }))]))
    const of = (project: Project) => all.get(project.repo?.toLowerCase() ?? '') ?? []
    return { of, one: (project: Project, skill: string): SkillPull | undefined => of(project).find(p => p.title.split(/[\s,]+/).includes(skill)), open: [...all].flatMap(([repo, list]) => list.map(p => `${repo}#${p.number}`)).sort().join() }
  }, [])
  // One was merged or closed somewhere: what the projects have can have changed.
  const open = pulls?.open, was = useRef(open)
  useEffect(() => { if (was.current !== undefined && open !== was.current) readAgain(); was.current = open }, [open])
  return { repos, shelf: repos && !repos.length ? { libraries: [], errors: [] } as Shelf : shelf.data, error: shelf.error, busy: shelf.busy || copies.busy, projects: projects ?? [], copies: copies.data, pull: pulls?.one ?? NO_PULL, pullsOf: pulls?.of ?? NO_PULLS }
}

export const copiesOf = (all: ProjectCopies[] | undefined, repo: string, skill: string) =>
  (all ?? []).flatMap(({ project, copies }) => copies.filter(c => c.skill === skill && c.repo.toLowerCase() === repo.toLowerCase()).map(copy => ({ project, copy })))

export const agentPrompt = (repo: string, skill: string) => `Add the skill ${repo}:${skill} to this project with DevFlow’s skill_project tool (do: "add"), then show me git status.`

/* Stand-ins, for the shape of the page while it loads. */
const sample = (name: string, words: string): Skill => ({ name, description: words, dir: name, head: { name, description: words, block: '' }, files: [{ path: 'SKILL.md', sha: name, mode: '100644', size: 4000 }, { path: 'references/one.md', sha: `${name}1`, mode: '100644', size: 4000 }] })
export const SAMPLE: Library = {
  repo: 'someone/skills', branch: 'main', commit: '0'.repeat(40), canPush: false, private: false, problems: [],
  skills: [sample('one-skill', 'Use when something has to be done in the way it is done here, every time.'), sample('another', 'Use when explaining how a thing works.'), sample('a-third-skill', 'Use when a page or a component is planned, made or reviewed.'), sample('fourth', 'Use when asked.')],
}
