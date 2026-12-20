import React from 'react'
import { BookMarked, CircleDot, GitPullRequest } from 'lucide-react'
import * as work from '../../core/github/work'
import type { Project } from '../../core/model/schemas'
import { projectHref } from '../../app/hooks'
import { navigate } from '../../app/router'
import type { Source } from './online'

const visit = (url: string) => { window.open(url, '_blank', 'noopener') }

/** The person's own part of GitHub: issues and pull requests they are in, and their repos. All of it is a page of its own. */
export function githubSources(projects: Project[]): Source[] {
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
