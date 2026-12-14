import { useEffect, useMemo, useState } from 'react'
import type { Project } from '../core/model/schemas'
import { overview, type RepoOverview } from '../core/github/code'
import { useRecords } from './hooks'

export interface LinkedRepo {
  fullName: string
  project: Project | null
  /** The repository record, when the link was made from Repositories (not just set on a project). */
  recordId: string | null
}

/** Every GitHub repo linked to this workspace: repository records plus repos set on projects. */
export function useLinkedRepos(): LinkedRepo[] | undefined {
  const records = useRecords('repository')
  const projects = useRecords('project')
  return useMemo(() => {
    if (!records || !projects) return undefined
    const byName = new Map<string, LinkedRepo>()
    for (const r of records) {
      byName.set(r.fullName.toLowerCase(), { fullName: r.fullName, project: projects.find(p => p.id === r.projectId) ?? null, recordId: r.id })
    }
    for (const p of projects) {
      if (!p.repoFullName) continue
      const key = p.repoFullName.toLowerCase()
      const existing = byName.get(key)
      if (existing) existing.project ??= p
      else byName.set(key, { fullName: p.repoFullName, project: p, recordId: null })
    }
    return [...byName.values()].sort((a, b) => a.fullName.localeCompare(b.fullName))
  }, [records, projects])
}

/** Open issues/PRs and recent commits of the given repos, cached briefly; refresh() goes back to GitHub. */
export function useRepoOverview(repos: { fullName: string }[] | undefined) {
  const [data, setData] = useState<RepoOverview[] | null>(null)
  const [loading, setLoading] = useState(false)
  const names = repos?.map(r => r.fullName).join(',') ?? ''
  const load = async (fresh = false) => {
    if (!repos) return
    setLoading(true)
    setData(await overview(repos.map(r => r.fullName), fresh))
    setLoading(false)
  }
  useEffect(() => { load() }, [names]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading, refresh: () => load(true) }
}

/** "owner/repo" from "owner/repo", a github.com URL or a clone URL. */
export const parseRepoInput = (input: string) => /(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(input.trim())?.[1] ?? null
