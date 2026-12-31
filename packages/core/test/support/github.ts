import { refreshRepo } from '@devflow/core/github/automation'
import { ctx, db, getTask, project, task } from '../../../../tests/support/helpers'

export const REPO = 'octo/app'

export const setup = async (over: Record<string, unknown> = {}) => {
  ctx.gh.addRepo(REPO, { files: { 'README.md': '# App' } })
  const p = await project({ repo: REPO, ...over })
  const t = await task(p.id, 'Login')
  await refreshRepo(p)
  return { p, t, refresh: async () => { await refreshRepo((await db.projects.get(p.id))!); return getTask(t.id) } }
}
