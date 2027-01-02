import { connectGoogle, disconnectGoogle, getGoogle, googleToken, setAgentAccess } from '@devflow/core/google/auth'
import { refShown } from '@devflow/core/google/links'
import { repoOf } from '@devflow/core/github/repoOf'
import type { Project } from '@devflow/core/model/schemas'
import { setLocal } from '@devflow/core/session'
import { blockItems } from '@devflow/kit/editor/menus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { alsoOn, forgetFlags, getChoices, isOn, shows } from '@devflow/core/modules/flags'
import { every, registerModules } from '@devflow/kit/registry/registry'
import { PARTS } from '@devflow/modules/system/ui'
import { menuOfModule } from '@devflow/modules/system/worker'
import { kindOn, scanNow } from '@devflow/kit/computer/scan'
import { db as computer } from '@devflow/core/databases/client'
import { search } from '@devflow/core/query'
import { db, execute } from '../../../tests/support/helpers'
import { turn, agent } from './support/modules'

registerModules(PARTS)

beforeEach(forgetFlags)

describe('snippets and skills', () => {
  it('go from the pages, the commands, the search and what agents can do, and come back whole', async () => {
    const made = (await execute('snippet.create', { title: 'Debounce', body: 'const wait = 200', language: 'typescript' })).result as { id: string }
    const seen = () => ({
      shown: [shows('pages', 'snippets'), shows('commands', 'new.snippet'), shows('commands', 'go.snippets'), shows('pages', 'skills/a/b/c'), shows('commands', 'new.skill')],
      sources: every('search').map(s => s.module), tools: toolList(agentTools({ openPage() {} })).map(t => t.name).filter(n => /^(snippet|skill)/.test(n)),
    })
    const before = seen()
    expect(before.shown.every(Boolean)).toBe(true)
    expect(before.sources).toEqual(expect.arrayContaining(['snippets', 'skills']))
    expect(before.tools).toEqual(expect.arrayContaining(['snippet_create', 'snippet_update', 'skills', 'skill_write', 'skill_project']))
    expect((await search('debounce')).map(h => h.id)).toEqual([made.id])

    await turn({ snippets: false, skills: false })
    const off = seen()
    expect(off.shown.some(Boolean)).toBe(false)
    expect(off.tools).toEqual([])
    expect(off.sources).not.toContain('snippets')
    expect(await search('debounce')).toEqual([])
    expect(await search('debounce', { types: ['snippet'] })).toEqual([])
    expect(await db.snippets.get(made.id)).toMatchObject({ title: 'Debounce', deletedAt: null })

    await turn({ snippets: true, skills: true })
    expect(seen()).toEqual(before)
    expect((await search('debounce')).map(h => h.id)).toEqual([made.id])
  })
})

describe('databases and API requests', () => {
  const views = () => every('projectData').map(v => v.value)
  const tools = () => toolList(agentTools({ openPage() {} })).map(t => t.name)
  it('go one by one from the pages, the commands and the project’s Data tab', async () => {
    expect(views()).toEqual(['connections', 'api'])
    expect(tools()).toContain('erd_import')
    await turn({ 'data.caches': false })
    expect([shows('pages', 'caches/x'), shows('commands', 'go.caches'), shows('commands', 'new.cache')]).toEqual([false, false, false])
    expect([shows('pages', 'databases/x'), shows('pages', 'storage'), shows('commands', 'new.database')]).toEqual([true, true, true])
    expect(kindOn('redis')).toBe(false)
    expect(kindOn('postgres')).toBe(true)

    await turn({ data: false })
    expect(views()).toEqual(['api'])
    expect(tools()).not.toContain('erd_import')
    expect([shows('pages', 'storage'), shows('commands', 'data.add'), shows('pages', 'api')]).toEqual([false, false, true])

    await turn({ data: false, api: false })
    expect(views()).toEqual([])
    expect([shows('pages', 'api'), shows('commands', 'new.request'), shows('commands', 'api.send'), shows('records', 'request')]).toEqual([false, false, false, false])
    await turn({ data: true, api: true, 'data.caches': true })
    expect(views()).toEqual(['connections', 'api'])
  })
  it('nothing on this computer is looked for while databases are off', async () => {
    const asked = vi.spyOn(computer, 'discover').mockResolvedValue({ servers: [], docker: 'off' } as never)
    await turn({ data: false })
    await scanNow(false)
    expect(asked).not.toHaveBeenCalled()
    await turn({ data: true })
    await scanNow(false)
    expect(asked).toHaveBeenCalledTimes(1)
    asked.mockRestore()
  })
})

describe('project folders, bug reports and agents', () => {
  it('go from the project, the task menu, Chrome’s menu and Settings', async () => {
    const seen = () => ({
      tabs: every('projectTabs').map(t => t.path).filter(t => ['notes', 'docs', 'handoff', 'folder'].includes(t)), inFolder: every('folderActions').map(a => a.value), menu: !!menuOfModule('bug'),
      shown: [shows('commands', 'project.folder'), shows('commands', 'folder.work'), shows('tools', 'code_map'), shows('tools', 'page_audit'), shows('pages', 'bug'), shows('settings', 'agents'), shows('commands', 'settings.agents'), shows('kinds', 'app.approval')],
    })
    const before = seen()
    expect(before.shown.every(Boolean)).toBe(true)
    expect(before).toMatchObject({ tabs: ['notes', 'docs', 'handoff', 'folder'], inFolder: ['local-branch', 'local-worktree'], menu: true })
    await turn({ local: false, capture: false, agents: false, inspect: false })
    const off = seen()
    expect(off).toMatchObject({ tabs: ['notes', 'docs', 'handoff'], inFolder: [], menu: false })
    expect(off.shown.some(Boolean)).toBe(false)
    expect([shows('commands', 'project.tasks'), shows('pages', 'approvals')]).toEqual([true, true])
    await turn({ local: true, capture: true, agents: true, inspect: true })
    expect(seen()).toEqual(before)
  })
})

describe('notes and handoffs', () => {
  it('go one without the other from the project, the commands, the search and what agents can do', async () => {
    const project = (await execute('project.create', { name: 'Harbour' })).result as { id: string }
    const task = (await execute('task.create', { title: 'Lay the quay', projectId: project.id })).result as { id: string }
    const note = (await execute('note.create', { title: 'Granite', body: 'Granite lasts longest', projectId: project.id })).result as { id: string }
    const handoff = (await execute('task.handoff', { id: task.id, done: 'Granite ordered', next: 'Wait for the granite' })).result as { id: string }
    const tools = () => toolList(agentTools({ openPage() {} })).map(t => t.name).filter(n => /^note_|handoff/.test(n)).sort()
    const seen = async () => ({
      tabs: every('projectTabs').filter(t => ['notes', 'handoff'].includes(t.path)).map(t => t.path), all: every('allPages').map(p => p.path).filter(p => p === 'notes'), tools: tools(),
      shown: [shows('pages', 'inbox/notes'), shows('commands', 'new.note'), shows('commands', 'project.notes'), shows('commands', 'new.handoff'), shows('commands', 'project.handoff')],
      found: (await search('granite', { types: ['note'] })).map(h => h.id).sort(),
    })
    const before = await seen()
    expect(before).toMatchObject({ tabs: ['notes', 'handoff'], all: ['notes'], shown: [true, true, true, true, true], found: [note.id, handoff.id].sort() })
    expect(before.tools).toEqual(expect.arrayContaining(['note_create', 'note_update', 'task_handoff', 'handoff_done']))
    expect(await Promise.all(every('projectTabs').filter(t => t.count && ['notes', 'handoff'].includes(t.path)).map(t => t.count!(project.id)))).toEqual([1, 1])

    await turn({ notes: false })
    expect(await seen()).toEqual({ tabs: ['handoff'], all: [], tools: ['handoff_done', 'task_handoff'], shown: [false, false, false, true, true], found: [handoff.id] })
    await turn({ notes: true, handoffs: false })
    const other = await seen()
    expect(other).toMatchObject({ tabs: ['notes'], all: ['notes'], shown: [true, true, true, false, false], found: [note.id] })
    expect(other.tools).not.toContain('task_handoff')
    expect(await db.notes.get(handoff.id)).toMatchObject({ deletedAt: null })

    await turn({ handoffs: true })
    expect(await seen()).toEqual(before)
  })
})

describe('docs', () => {
  it('go from the project, the commands, the search and what agents can do, and their parts from the blocks', async () => {
    const project = (await execute('project.create', { name: 'Quarry' })).result as { id: string }
    const doc = (await execute('doc.create', { title: 'Basalt', body: 'Basalt is heavy', projectId: project.id, template: 'blank', format: 'md' })).result as { id: string }
    const seen = async () => ({
      tab: every('projectTabs').some(t => t.path === 'docs'), all: every('allPages').some(p => p.path === 'docs'),
      tools: toolList(agentTools({ openPage() {} })).map(t => t.name).filter(n => /^(doc_|erd_(read|edit))/.test(n)).sort(),
      shown: [shows('pages', 'inbox/docs'), shows('pages', `inbox/docs/${doc.id}`), shows('commands', 'new.doc'), shows('commands', 'new.review'), shows('commands', 'project.docs'), shows('commands', 'doc.edit')],
      found: (await search('basalt')).map(h => h.id), blocks: blockItems().map(b => b.id).filter(b => ['diagram', 'erd', 'table'].includes(b)),
    })
    const before = await seen()
    expect(before).toMatchObject({ tab: true, all: true, found: [doc.id], blocks: ['table', 'diagram', 'erd'] })
    expect(before.shown.every(Boolean)).toBe(true)
    expect(before.tools).toEqual(expect.arrayContaining(['doc_create', 'doc_update', 'doc_attach', 'doc_link', 'erd_read', 'erd_edit']))
    expect(await every('projectTabs').find(t => t.path === 'docs')!.count!(project.id)).toBe(1)

    await turn({ 'docs.erd': false })
    expect(await seen()).toMatchObject({ tab: true, blocks: ['table', 'diagram'], tools: before.tools.filter(t => !t.startsWith('erd_')) })
    await turn({ 'docs.erd': true, docs: false })
    const off = await seen()
    expect(off).toMatchObject({ tab: false, all: false, tools: [], found: [], blocks: ['table'] })
    expect(off.shown.some(Boolean)).toBe(false)
    expect(shows('pages', 'google/docs')).toBe(true)
    expect(shows('tools', 'docs_write')).toBe(true)
    expect(await db.docs.get(doc.id)).toMatchObject({ deletedAt: null })

    await turn({ docs: true })
    expect(await seen()).toEqual(before)
  })
})

describe('google', () => {
  const account = { email: 'ana@example.com', name: null, picture: null, services: ['gmail', 'calendar', 'drive', 'docs', 'photos', 'contacts'], agents: {} }
  const list = ['pages', 'commands', 'kinds', 'tools', 'settings'] as const
  const of = (what: [typeof list[number], string][]) => what.map(([l, id]) => shows(l, id))
  it('is as if it weren’t connected while it is off, and is connected again after', async () => {
    await setLocal('devflow_google', account)
    const all: [typeof list[number], string][] = [['pages', 'google/gmail/inbox/t1'], ['pages', 'google/docs'], ['commands', 'new.mail'], ['commands', 'project.google'], ['commands', 'go.google/drive'], ['kinds', 'google.gmail'], ['tools', 'gmail_read'], ['tools', 'sheets_write'], ['tools', 'google_write'], ['settings', 'connections']]
    const parts = () => (['projectTabs', 'overview', 'taskFacts', 'linkedFile', 'online', 'details'] as const).map(w => every(w).filter(x => x.module.startsWith('google')).length)
    const before = parts()
    expect(of(all).every(Boolean)).toBe(true)
    expect(before.every(Boolean)).toBe(true)
    await turn({ google: false })
    expect(await getGoogle()).toBeNull()
    expect(of(all).some(Boolean)).toBe(false)
    expect(parts().some(Boolean)).toBe(false)
    expect(shows('tools', 'doc_link')).toBe(true)
    await expect(googleToken('gmail')).rejects.toThrow('Gmail is turned off')
    await expect(connectGoogle(['drive'])).rejects.toThrow('Google Drive is turned off')
    await turn({ google: true })
    expect(await getGoogle()).toEqual(account)
    expect(parts()).toEqual(before)
  })
  it('leaves out one service, and a change to the account keeps it connected', async () => {
    await setLocal('devflow_google', account)
    await turn({ 'google.gmail': false })
    expect((await getGoogle())!.services).toEqual(['calendar', 'drive', 'docs', 'photos', 'contacts'])
    expect([shows('tools', 'gmail_read'), shows('tools', 'calendar_events'), refShown({ kind: 'mail' }), refShown({ kind: 'event' })]).toEqual([false, true, false, true])
    await setAgentAccess('drive', 'read')
    await disconnectGoogle('photos')
    await turn({ 'google.gmail': true })
    expect(await getGoogle()).toMatchObject({ services: ['gmail', 'calendar', 'drive', 'docs', 'contacts'], agents: { drive: 'read' } })
  })
})

describe('GitHub', () => {
  it('goes whole, or one part of it, and the project keeps its repo', async () => {
    const project = (await execute('project.create', { name: 'Harbour', repo: 'ana/harbour' })).result as Project
    const seen = () => ({
      account: shows('pages', 'github/pulls') && shows('commands', 'new.gist') && shows('tools', 'github_account') && shows('kinds', 'github.mention'),
      repos: shows('commands', 'project.github') && shows('commands', 'repo.code') && shows('tools', 'repo_read') && shows('kinds', 'repo.pr_opened') && every('projectAside').length > 0 && !!repoOf(project),
      follows: isOn('github.automation'),
    })
    expect(seen()).toEqual({ account: true, repos: true, follows: true })
    await turn({ 'github.repos': false })
    expect(seen()).toEqual({ account: true, repos: false, follows: false })
    await turn({ 'github.repos': true, 'github.account': false })
    expect(seen()).toEqual({ account: false, repos: true, follows: true })
    await turn({ github: false })
    expect(seen()).toEqual({ account: false, repos: false, follows: false })
    expect((await db.projects.get(project.id))!.repo).toBe('ana/harbour')
    await turn({ github: true, 'github.account': true })
    expect(seen()).toEqual({ account: true, repos: true, follows: true })
  })
})

describe('projects, tasks and the roadmap', () => {
  const NAMES = /^(tasks|task_|project_(create|update)|folder_|roadmap_|milestone_|phase_|status_|inbox_add)/
  const seen = async () => ({
    pages: ['projects', 'projects/x', 'inbox', 'inbox/notes'].filter(p => shows('pages', p)),
    commands: ['new.project', 'new.folder', 'new.task', 'new.status', 'new.phase', 'new.milestone', 'new.review', 'project.overview', 'project.tasks', 'project.roadmap', 'task.done'].filter(c => shows('commands', c)),
    kinds: ['app.task_due', 'app.milestone_due'].filter(k => shows('kinds', k)),
    tools: [...new Set(toolList(agentTools({ openPage() {} })).map(t => t.name).filter(n => NAMES.test(n)).map(n => n.split('_')[0]))].sort(),
    windows: every('details').map(d => d.param).filter(p => p === 'task' || p === 'milestone'),
    menu: ['selection', 'link', 'page'].filter(id => menuOfModule(id)),
    found: [...new Set((await search('harbour')).map(h => h.type))].sort(),
    statuses: shows('settings', 'statuses'),
  })
  it('go one by one, and come back whole', async () => {
    const project = (await execute('project.create', { name: 'Harbour' })).result as Project
    await execute('roadmap.apply', { projectId: project.id, phases: [{ title: 'Harbour opens', milestones: [{ title: 'Harbour wall', tasks: [{ title: 'Pour the harbour wall' }] }] }] })
    const all = await seen()
    expect(all).toMatchObject({
      pages: ['projects', 'projects/x', 'inbox', 'inbox/notes'], kinds: ['app.task_due', 'app.milestone_due'], windows: ['task', 'milestone'], menu: ['selection', 'link', 'page'],
      tools: ['folder', 'inbox', 'milestone', 'phase', 'project', 'roadmap', 'status', 'task', 'tasks'], found: ['milestone', 'phase', 'project', 'task'], statuses: true,
    })
    expect(all.commands).toHaveLength(11)

    await turn({ roadmap: false })
    expect(await seen()).toMatchObject({ windows: ['task'], kinds: ['app.task_due'], found: ['project', 'task'], tools: ['folder', 'inbox', 'project', 'status', 'task', 'tasks'] })

    await turn({ roadmap: true, tasks: false })
    expect(await seen()).toEqual({
      pages: ['projects', 'projects/x', 'inbox/notes'], commands: ['new.project', 'new.folder', 'new.status', 'project.overview'], kinds: [], tools: ['folder', 'project', 'status'],
      windows: [], menu: [], found: ['project'], statuses: true,
    })
    expect(isOn('capture')).toBe(false)
    expect(isOn('github.automation')).toBe(false)

    await turn({ tasks: true, projects: false })
    expect(await seen()).toEqual({
      pages: ['inbox', 'inbox/notes'], commands: ['new.task', 'new.status', 'task.done'], kinds: ['app.task_due'], tools: ['inbox', 'status', 'task', 'tasks'],
      windows: ['task'], menu: ['selection', 'link', 'page'], found: ['task'], statuses: true,
    })
    for (const id of ['handoffs', 'local', 'github.repos', 'projects.folders']) expect(isOn(id), id).toBe(false)

    await turn({ tasks: false })
    expect(await seen()).toEqual({ pages: ['inbox/notes'], commands: [], kinds: [], tools: [], windows: [], menu: [], found: [], statuses: false })
    // It is all still there, for the backup and for when they are on again.
    expect([await db.projects.count(), await db.milestones.count(), await db.tasks.count()]).toEqual([1, 1, 1])

    await turn({ projects: true, tasks: true })
    expect(await seen()).toEqual(all)
  })
  it('keeps folders only while notes or docs are on', async () => {
    await turn({ notes: false })
    expect(shows('commands', 'new.folder')).toBe(true)
    await turn({ docs: false })
    expect(shows('commands', 'new.folder')).toBe(false)
    expect(alsoOn('projects.folders', await getChoices())).toEqual(['notes'])
  })
  it('tell an agent only of what is on', async () => {
    const project = (await execute('project.create', { name: 'Harbour' })).result as Project
    await execute('task.create', { projectId: project.id, title: 'Pour the wall' })
    const tools = agentTools({ openPage() {} }), ask = async (name: string, input: object) => JSON.parse((await runTool(tools, name, input, agent)).content[0].text)
    await turn({ tasks: false })
    expect((await ask('overview', {})).projects).toMatchObject([{ name: 'Harbour', openTasks: 0 }])
    await turn({ tasks: true, projects: false })
    expect((await ask('overview', {})).projects).toEqual([])
    expect((await runTool(tools, 'get', { type: 'project', id: project.id }, agent)).content[0].text).toContain('turned')
  })
})
