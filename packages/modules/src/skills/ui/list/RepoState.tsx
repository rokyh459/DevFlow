import { ArrowUpCircle, File, FolderKanban, GitBranch, GitMerge, GitPullRequest } from 'lucide-react'
import type { Library, Skill } from '@devflow/core/skills/library'
import type { Project } from '@devflow/core/model/schemas'
import { act, projectHref, repoAct, useBusy } from '@devflow/kit/data/hooks'
import { plural } from '@devflow/kit/data/format'
import { href } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Dropdown, Pill } from '@devflow/ui'
import { mergePull } from '@devflow/kit/code/merge'
import { readAgain, useBranches, type ProjectCopies, type SkillPull } from '../shared'
import type { Entry } from './entries'

/** A pull request DevFlow opened for a project's skills, waiting to be merged. */
export function WaitingPull({ project, pull }: { project: Project; pull: SkillPull }) {
  const ready = pull.canPush && !pull.draft && pull.mergeable !== false
  return (
    <div className="notice skill-behind"><GitPullRequest size={16} /><span><strong>{project.name}</strong>: “{pull.title}” {ready ? 'waits to be merged.' : pull.mergeable === false ? 'has conflicts.' : 'is open.'}</span>
      <ButtonLink size="s" variant="ghost" href={href(`${projectHref(project)}?pr=${pull.number}`)}>See changes</ButtonLink>
      {ready && <Button small icon={<GitMerge size={13} />} onClick={() => mergePull(project, pull, readAgain)}>Merge…</Button>}</div>
  )
}

export function BehindNotice({ behind }: { behind: ProjectCopies[] }) {
  const [busy, run] = useBusy(), n = behind.reduce((k, b) => k + b.copies.length, 0)
  const where = behind.map(b => b.project.name).join(', ')
  return (
    <div className="notice skill-behind"><ArrowUpCircle size={16} /><span>{plural(n, 'copy', 'copies')} in {behind.length > 3 ? plural(behind.length, 'project') : where} {n === 1 ? 'is' : 'are'} behind.</span>
      <Button small loading={busy} onClick={() => run(async () => {
        for (const b of behind) await repoAct('skill.update', { projectId: b.project.id, skills: b.copies.map(c => c.skill) })
        readAgain()
      })}>{behind.length === 1 ? 'Open a pull request' : `Open ${behind.length} pull requests`}</Button></div>
  )
}

/** Which branch the skills come from: here, for agents, and for what the copies in projects are compared with. */
export function BranchPick({ library: { repo, branch, defaultBranch } }: { library: Library }) {
  const branches = useBranches(repo), all = [...new Set([...(defaultBranch ? [defaultBranch] : []), branch, ...(branches ?? [])])]
  return (
    <Dropdown<string> size="s" className="skill-branch" label={`Branch of ${repo}`} icon={<GitBranch size={14} />} value={branch} searchable={all.length > 8} searchPlaceholder="Find a branch…"
      options={all.map(b => ({ value: b, label: b, description: b === defaultBranch ? 'Default branch' : undefined }))}
      onChange={b => { if (b && b !== branch) void act('skills.connect', { repo, branch: b === defaultBranch ? null : b }) }} />
  )
}

export const disconnect = (repo: string) => act('skills.disconnect', { repo })
export function RepoError({ repo, error, branch }: { repo: string; error: string; branch?: string | null }) {
  return <div className="notice amber"><div><strong>{repo}</strong> couldn’t be read. {error}
    <div className="notice-actions"><Button small onClick={readAgain}>Try again</Button>{branch && <Button small onClick={() => act('skills.connect', { repo, branch: null })}>Use the default branch</Button>}<Button small variant="ghost" onClick={() => disconnect(repo)}>Disconnect</Button></div></div></div>
}

/** Where a skill is used, and what wants a look there. */
export function Standing({ entry: { states, used } }: { entry: Entry }) {
  const n = (state: string) => used.filter(u => u.copy.state === state).length
  return <>
    {states.includes('asked') && <Pill tone="blue">PR open</Pill>}
    {n('behind') > 0 && <Pill tone="amber">{n('behind')} behind</Pill>}
    {n('edited') > 0 && <Pill tone="violet">{n('edited')} edited</Pill>}
    {used.length > 0 && <span className="skill-fact" title={used.map(u => u.project.name).join(', ')}><FolderKanban size={13} aria-hidden="true" />{used.length === 1 ? used[0].project.name : plural(used.length, 'project')}</span>}
  </>
}
export const Files = ({ skill }: { skill: Skill }) => <span className="skill-fact"><File size={13} aria-hidden="true" />{plural(skill.files.length, 'file')}</span>
