import { beforeEach } from 'vitest'
import { DevFlowDB, useDatabase, db } from '@devflow/core/database/db'
import '@devflow/core/actions/entities'
import '@devflow/core/actions/work'
import '@devflow/modules/system/actions'
import '@devflow/core/actions/skills'
import '@devflow/core/actions/shortcuts'
import '@devflow/core/github/automation'
import { execute } from '@devflow/core/actions/registry'
import { GitHub } from '@devflow/core/github/client'
import { setGitHubFactory } from '@devflow/core/github/token'
import { setAuth } from '@devflow/core/session'
import { LogDB, useLogDatabase } from '@devflow/core/log/log'
import { SharedDB, useSharedDatabase } from '@devflow/core/database/shared'
import { forgetMove } from '@devflow/core/notify/notify'
import { resetWorkspaces } from '@devflow/core/workspace/registry'
import { FakeGitHub } from './fakeGitHub'
import type { Project, Task } from '@devflow/core/model/schemas'

export const TOKEN = { token: 't', login: 'octo', name: null, avatarUrl: null, method: 'token' as const }
let n = 0
export const newDevice = async () => {
  const fresh = new DevFlowDB(`test-${++n}-${Math.random()}`)
  useDatabase(fresh)
  // Notifications of every workspace, and the workspaces themselves, start empty with each device.
  useSharedDatabase(new SharedDB(`test-shared-${n}-${Math.random()}`))
  useLogDatabase(new LogDB(`test-log-${n}-${Math.random()}`))
  forgetMove()
  resetWorkspaces()
  await setAuth(TOKEN)
  return fresh
}
export const ctx = { gh: new FakeGitHub() }
beforeEach(async () => {
  await newDevice()
  ctx.gh = new FakeGitHub()
  setGitHubFactory(t => new GitHub(t, ctx.gh.fetch))
})
export const client = () => new GitHub('t', ctx.gh.fetch)
export const project = async (over: Record<string, unknown> = {}): Promise<Project> => (await execute('project.create', { name: 'Dev Flow', ...over })).result
export const task = async (projectId: string | null, title: string, over: Record<string, unknown> = {}): Promise<Task> => (await execute('task.create', { projectId, title, ...over })).result
export const getTask = async (id: string) => (await db.tasks.get(id))!
export { db, execute }
