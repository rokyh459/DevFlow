import { BookMarked, CircleDot, GitBranch, GitCommitHorizontal, GitPullRequest, Tag } from 'lucide-react'
import * as work from '@devflow/core/github/work'
import { projectHref } from '@devflow/kit/data/hooks'
import { navigate } from '@devflow/kit/routing/router'
import type { Entry, Source } from '@devflow/kit/registry/search'
import { getAuth } from '@devflow/core/session'
import { db } from '@devflow/core/database/db'

const visit = (url: string) => { window.open(url, '_blank', 'noopener') }

/** The person's own part of GitHub: issues and pull requests they are in, and their repos. All of it is a page of its own. */
export async function githubSources(): Promise<Source[]> {
  if (!(await getAuth())) return []
  const projects = await live()
  const projectOf = (repo: string) => projects.find(p => p.repo?.toLowerCase() === repo.toLowerCase())
  return [
    { name: 'GitHub', find: async term => {
      const [issues, repos] = await Promise.all([work.search('issues', `${term} involves:@me`), work.search('repos', `${term} user:@me fork:true`)])
      return [
        ...issues.items.slice(0, 10).map(i => {
          const project = projectOf(i.repo)
          return {
            id: `gh-${i.repo.toLowerCase()}#${i.number}`, label: i.title, hint: `${i.repo}#${i.number}`, icon: i.pull ? <GitPullRequest size={15} /> : <CircleDot size={15} />, group: i.pull ? 'Pull requests' : 'Issues',
            open: () => (project ? navigate(projectHref(project, 'github'), { show: i.pull ? 'pulls' : 'issues', [i.pull ? 'pr' : 'issue']: String(i.number) }) : visit(i.url)),
          }
        }),
        ...repos.items.slice(0, 6).map(r => {
          const project = projectOf(r.repo)
          return { id: `gh-repo-${r.repo.toLowerCase()}`, label: r.repo, hint: project ? `Project ${project.name}` : 'Opens on GitHub', body: r.about, icon: <BookMarked size={15} />, group: 'Repositories', open: () => (project ? navigate(projectHref(project, 'github')) : visit(r.url)) }
        }),
      ]
    } },
  ]
}

const live = async () => (await db.projects.toArray()).filter(p => !p.deletedAt)

/** What is known of the projects' repos, found without asking GitHub. */
export async function repoEntries(): Promise<Entry[]> {
  const [projects, snapshots] = await Promise.all([live(), db.repoCache.toArray()]), entries: Entry[] = []
  const repos = new Map(snapshots.map(s => [s.repo.toLowerCase(), s]))
  for (const p of projects) {
    const s = p.repo && repos.get(p.repo.toLowerCase())
    if (!s) continue
    const at = projectHref(p, 'github'), repo = s.repo.toLowerCase(), add = (e: Omit<Entry, 'hint' | 'open'> & { hint?: string }, params: Record<string, string>) => entries.push({ hint: p.name, ...e, open: () => navigate(at, params) })
    for (const i of s.issues) add({ id: `gh-${repo}#${i.number}`, label: i.title, body: i.body, keys: [`#${i.number}`, ...i.labels.map(l => l.name)], hint: `${p.name} #${i.number}`, icon: <CircleDot size={15} />, group: 'Issues' }, { show: 'issues', issue: String(i.number) })
    for (const i of s.pulls) add({ id: `gh-${repo}#${i.number}`, label: i.title, body: `${i.body} ${i.head}`, keys: [`#${i.number}`], hint: `${p.name} #${i.number}`, icon: <GitPullRequest size={15} />, group: 'Pull requests' }, { show: 'pulls', pr: String(i.number) })
    for (const b of s.branches) add({ id: `gh-${repo}/branch/${b.name}`, label: b.name, icon: <GitBranch size={15} />, group: 'Branches' }, { show: 'branches' })
    for (const c of s.commits) add({ id: `gh-${repo}/commit/${c.sha}`, label: c.message.split('\n')[0], body: c.message, keys: [c.sha, c.sha.slice(0, 7)], hint: `${p.name} · ${c.sha.slice(0, 7)}`, icon: <GitCommitHorizontal size={15} />, group: 'Commits' }, { show: 'commits', commit: c.sha })
    for (const r of s.details?.releases ?? []) add({ id: `gh-${repo}/release/${r.tag}`, label: r.name || r.tag, keys: [r.tag], icon: <Tag size={15} />, group: 'Releases' }, { show: 'releases', release: r.tag })
  }
  return entries
}
