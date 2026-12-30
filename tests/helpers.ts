import { beforeEach } from 'vitest'
import { DevFlowDB, useDatabase, db } from '../src/database/db'
import '../src/core/actions/entities'
import '../src/core/actions/work'
import '../src/core/actions/routine'
import '../src/core/actions/timer'
import '../src/core/actions/planDay'
import '../src/core/actions/journal'
import '../src/core/actions/autoHabits'
import '../src/core/actions/skills'
import '../src/core/actions/shortcuts'
import '../src/core/github/automation'
import { execute } from '../src/core/actions/registry'
import { GitHub, setGitHubFactory } from '../src/core/github/client'
import { setAuth } from '../src/core/session'
import { LogDB, useLogDatabase } from '../src/core/log/log'
import { SharedDB, useSharedDatabase } from '../src/database/shared'
import { forgetMove } from '../src/core/notify/notify'
import { resetWorkspaces } from '../src/core/workspace/registry'
import { FakeGitHub } from './fakeGitHub'
import type { Project, Task } from '../src/core/model/schemas'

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
