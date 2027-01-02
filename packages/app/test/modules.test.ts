import { beforeEach, describe, expect, it } from 'vitest'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { undoRun } from '@devflow/core/actions/registry'
import { COMMANDS } from '@devflow/core/shortcuts/commands'
import { KINDS } from '@devflow/core/notify/catalog'
import { decide } from '@devflow/core/notify/gate'
import { readPrefs } from '@devflow/core/notify/prefs'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { NAV } from '@devflow/kit/routing/nav'
import { MOVED_SETTINGS, SETTINGS_SECTIONS } from '@devflow/app/shell/settingsNav'
import { MODULE, MODULES, ownerOf, parentOf } from '@devflow/core/modules/catalog'
import { alsoOn, choicesOf, PRESETS, presetNow, forgetFlags, getChoices, goesWith, isOn, loadFlags, shows } from '@devflow/core/modules/flags'
import { every, registerModules } from '@devflow/kit/registry/registry'
import { PARTS } from '@devflow/modules/system/ui'
import { buttonOfModule, noticesOfModules, tickModules } from '@devflow/modules/system/worker'
import { TIMER_KEY } from '@devflow/core/routine/timer'
import { ENTITY_TYPES } from '@devflow/core/model/schemas'
import { client, db, execute, newDevice } from '../../../tests/support/helpers'
import { turn, agent } from './support/modules'

registerModules(PARTS)

beforeEach(forgetFlags)

describe('the catalog', () => {
  it('has each id once, and every part and need in it', () => {
    expect(MODULE.size).toBe(MODULES.length)
    for (const m of MODULES) for (const id of [parentOf(m.id), ...(m.needs ?? [])]) if (id) expect(MODULE.has(id), `${m.id}: ${id}`).toBe(true)
  })
  it('names only what exists', () => {
    const real = {
      commands: COMMANDS.map(c => c.id), kinds: KINDS.map(k => k.kind), pages: [...NAV.map(n => n.path), 'routine/run/x', 'projects/x', 'skills/x', 'databases/x', 'caches/x', 'storage/x', 'inbox/docs/x', 'add', 'google', ...['gmail', 'calendar', 'drive', 'docs', 'photos'].map(x => `google/${x}/x`),
        'bug', 'inspect'],
      settings: [...SETTINGS_SECTIONS.map(s => s.id as string), ...Object.keys(MOVED_SETTINGS)], records: ENTITY_TYPES as readonly string[], tools: agentTools({ openPage() {} }).map(t => t.name),
    }
    for (const m of MODULES) for (const list of Object.keys(real) as (keyof typeof real)[]) for (const id of m[list] ?? [])
      expect(real[list].some(x => (id.endsWith('*') ? x.startsWith(id.slice(0, -1)) : x === id)), `${m.id} ${list} ${id}`).toBe(true)
  })
  it('gives a page’s command to the page’s module', () => {
    expect(ownerOf('commands', 'go.routine/journal')).toBe('routine.journal')
    expect(ownerOf('commands', 'settings.routine')).toBe('routine')
    expect(ownerOf('commands', 'search')).toBeNull()
  })
})

describe('on and off', () => {
  it('starts with everything on, before and after it was read', async () => {
    forgetFlags()
    expect(isOn('routine.timer')).toBe(true)
    await loadFlags()
    expect(MODULES.every(m => isOn(m.id))).toBe(true)
  })
  it('takes the parts along, and remembers them', async () => {
    await turn({ 'routine.timer': false })
    await turn({ routine: false })
    expect([isOn('routine'), isOn('routine.journal')]).toEqual([false, false])
    await turn({ routine: true })
    expect([isOn('routine.journal'), isOn('routine.timer')]).toEqual([true, false])
  })
  it('knows no other modules', async () => {
    await expect(execute('modules.set', { choices: { nothing: false } })).rejects.toThrow('no module')
  })
  it('says what else has to change', () => {
    expect(alsoOn('routine.timer', { routine: false })).toEqual(['routine'])
    expect(goesWith('routine', {})).toEqual([])
  })
  it('can be undone', async () => {
    const { runId } = await turn({ routine: false })
    await undoRun(runId!)
    await loadFlags()
    expect(isOn('routine')).toBe(true)
  })
})

describe('in the background', () => {
  const missed = async () => {
    const at = new Date(Date.now() - 60_000)
    await execute('routine.prefs.update', { dayEnds: '00:00' })
    return (await execute('habit.create', { title: 'Read', time: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, remind: 0 })).result as { id: string }
  }
  it('reminds and answers buttons only while it is on', async () => {
    await missed()
    const told = async () => (await Promise.all(noticesOfModules().map(n => n.now()))).flat().map(n => n.kind)
    await loadFlags()
    expect(await told()).toEqual(['app.habit'])
    expect(buttonOfModule('app.habit')).toBeTruthy()
    await turn({ routine: false })
    expect(noticesOfModules().filter(n => n.module.startsWith('routine'))).toEqual([])
    expect(buttonOfModule('app.habit')).toBeUndefined()
  })
  it('leaves a timer alone while its part is off', async () => {
    await execute('timer.start', { title: 'Write', minutes: 1 })
    const t = (await db.kv.get(TIMER_KEY))!.value as { since: string }
    await db.kv.put({ key: TIMER_KEY, value: { ...t, since: new Date(Date.now() - 120_000).toISOString() } })
    await turn({ 'routine.timer': false })
    await tickModules({ read: false })
    expect((await db.kv.get(TIMER_KEY))!.value).toMatchObject({ title: 'Write' })
    await turn({ 'routine.timer': true })
    await tickModules({ read: false })
    expect((await db.kv.get(TIMER_KEY))?.value).not.toMatchObject({ phase: 'work', since: expect.any(String) })
  })
  it('gives the pages its slots only while it is on', async () => {
    await loadFlags()
    const slots = () => [every('home'), every('corner'), every('taskActions'), every('search')].map(x => x.filter(s => s.module.startsWith('routine')).length)
    expect(slots()).toEqual([1, 1, 2, 1])
    await turn({ 'routine.timer': false })
    expect(slots()).toEqual([1, 0, 1, 1])
    await turn({ routine: false })
    expect(slots()).toEqual([0, 0, 0, 0])
  })
})

describe('what is off', () => {
  it('has no pages, commands, settings or notifications', async () => {
    await turn({ routine: false })
    expect(NAV.filter(n => !shows('pages', n.path)).map(n => n.path)).toEqual(['routine', 'routine/routines', 'routine/insights', 'routine/journal'])
    expect(shows('pages', 'routine/run/abc')).toBe(false)
    expect(COMMANDS.filter(c => c.group === 'In the journal').some(c => shows('commands', c.id))).toBe(false)
    expect([shows('commands', 'task.focus'), shows('commands', 'task.done'), shows('settings', 'routine')]).toEqual([false, true, false])
    expect(decide({ kind: 'app.habit', source: 'app', projectId: null }, readPrefs({}), new Date(2026, 0, 5, 12)).store).toBe(false)
    expect(decide({ kind: 'app.task_due', source: 'app', projectId: null }, readPrefs({}), new Date(2026, 0, 5, 12)).store).toBe(true)
  })
  it('has no tools for agents, who can’t turn it on', async () => {
    const tools = agentTools({ openPage() {} })
    expect(toolList(tools).some(t => t.name === 'routine_get')).toBe(true)
    await turn({ routine: false })
    expect(toolList(tools).some(t => t.name.startsWith('routine_'))).toBe(false)
    expect((await runTool(tools, 'routine_get', {}, agent)).content[0].text).toContain('no tool')
    expect(tools.some(t => t.covers?.includes('modules.set'))).toBe(false)
  })
  it('is still backed up, and the choice with it', async () => {
    await execute('routine.create', { title: 'Morning' })
    await turn({ routine: false })
    await setUpBackup(client())
    await syncBackup(client())
    await newDevice(); forgetFlags()
    await setUpBackup(client())
    await syncBackup(client())
    expect(await db.routines.count()).toBe(1)
    expect(await getChoices()).toEqual({ routine: false })
    await loadFlags()
    expect(isOn('routine')).toBe(false)
  })
})

it('a preset says for every module whether it is on, and leaves the parts alone', async () => {
  await turn({ 'docs.erd': false })
  expect(presetNow(await getChoices())).toBe('all')
  for (const p of PRESETS) {
    for (const id of p.off) expect(MODULE.has(id), id).toBe(true)
    await turn(choicesOf(p))
    expect(presetNow(await getChoices())).toBe(p.id)
    // Nothing it leaves on waits for something it turned off.
    expect(MODULES.filter(m => !parentOf(m.id) && !isOn(m.id)).map(m => m.id).sort()).toEqual([...p.off].sort())
  }
  expect((await getChoices())['docs.erd']).toBe(false)
  await turn({ tasks: false })
  expect(presetNow(await getChoices())).toBeNull()
})

it('everything can be off at once, and nothing is left but DevFlow itself', async () => {
  await turn(Object.fromEntries(MODULES.filter(m => !parentOf(m.id)).map(m => [m.id, false])))
  expect(MODULES.filter(m => isOn(m.id))).toEqual([])
  expect(NAV.filter(n => shows('pages', n.path)).map(n => n.path)).toEqual(['home'])
  expect(COMMANDS.filter(c => shows('commands', c.id)).every(c => !ownerOf('commands', c.id))).toBe(true)
  expect(noticesOfModules()).toEqual([])
  expect(['home', 'corner', 'search', 'online', 'details', 'projectTabs', 'allPages', 'taskActions'].flatMap(p => every(p as 'home'))).toEqual([])
})
