import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { refreshRepo } from '@devflow/core/github/automation'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { db } from '@devflow/core/database/db'
import { isOn } from '@devflow/core/modules/flags'
import { useGhosted } from '@devflow/ui'
import { SNAP } from '@devflow/kit/data/samples'

const SAMPLE = [SNAP], NONE: RepoSnapshot[] = []
/** What is known of the projects' repos, kept fresh while someone looks. None while Project repos is off. */
export function useRepos(projects: Project[] | undefined): RepoSnapshot[] | undefined {
  const on = isOn('github.repos'), ghosted = useGhosted()
  const read = useLiveQuery(async () => (on ? db.repoCache.toArray() : NONE), [on]), repos = on && ghosted ? SAMPLE : read
  useFreshRepos(on ? projects : undefined, repos)
  return repos
}

/** Keeps the active projects' repos fresh while someone looks at Home. A repo that can't be read keeps what was known. */
function useFreshRepos(projects: Project[] | undefined, repos: RepoSnapshot[] | undefined) {
  const ready = !!projects && !!repos, ghosted = useGhosted()
  useEffect(() => {
    if (ghosted) return
    for (const p of projects ?? []) {
      const snap = p.repo && repos?.find(r => r.repo.toLowerCase() === p.repo!.toLowerCase())
      if (p.repo && (!snap || Date.now() - Date.parse(snap.at) > 5 * 60_000)) refreshRepo(p).catch(() => {})
    }
  }, [ready, projects?.map(p => p.repo).join()])
}
