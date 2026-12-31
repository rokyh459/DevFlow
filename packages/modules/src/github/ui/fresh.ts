import { useEffect } from 'react'
import { refreshRepo } from '@devflow/core/github/automation'
import type { Project } from '@devflow/core/model/schemas'
import { useSnapshot } from '@devflow/kit/data/hooks'
import { useGhosted } from '@devflow/ui'

/** Keep the repo fresh while someone looks at the project. */
export function useFreshRepo(project: Project) {
  const snap = useSnapshot(project.repo), ghosted = useGhosted()
  useEffect(() => {
    if (snap === undefined || !project.repo || ghosted) return
    if (!snap || Date.now() - Date.parse(snap.at) > 5 * 60_000) refreshRepo(project).catch(() => {})
  }, [project.id, project.repo, snap === undefined])
  return snap
}
