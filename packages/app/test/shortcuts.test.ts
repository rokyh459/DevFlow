import { describe, expect, it } from 'vitest'
import { moduleCommands, registerModules } from '@devflow/kit/registry/registry'
import { PARTS } from '@devflow/modules/system/ui'
import { conflicts, overridesOf, readStored, replaceKeys, resolve, swapKeys, takenBy, toStore, withKeys } from '@devflow/core/shortcuts/bindings'
import { COMMAND, COMMANDS } from '@devflow/core/shortcuts/commands'
import { capsOf, clash, isKeys, partsOf, refusal, sayKeys, strokeOf, strokesOf, worksInText } from '@devflow/core/shortcuts/keys'
import { getShortcuts, newerShortcuts, SHORTCUTS_KEY, shareShortcuts, shortcutsFile, takeShortcuts } from '@devflow/core/shortcuts/prefs'
import { createWorkspace } from '@devflow/core/workspace/registry'
import { databaseOf } from '@devflow/core/workspace/scope'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { client, execute, newDevice } from '../../../tests/support/helpers'

registerModules(PARTS)

const press = (key: string, code: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean; altGr?: boolean } = {}, mac = false) =>
  strokeOf({ key, code, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, altKey: !!mods.alt, shiftKey: !!mods.shift, getModifierState: k => k === 'AltGraph' && !!mods.altGr }, mac)

describe('reading keys', () => {
  it('writes a stroke the same way on a Mac and a PC', () => {
    expect(press('k', 'KeyK', { ctrl: true })).toBe('Mod+K')
    expect(press('k', 'KeyK', { meta: true }, true)).toBe('Mod+K')
    expect(press('k', 'KeyK', { ctrl: true }, true)).toBe('Ctrl+K')
    expect(press('k', 'KeyK', { meta: true })).toBeNull()
  })
  it('takes what Shift types as a key of its own, but keeps Shift on letters', () => {
    expect(press('?', 'Slash', { shift: true })).toBe('?')
    expect(press('D', 'KeyD', { shift: true })).toBe('Shift+D')
    expect(press('N', 'KeyN')).toBe('N') // Caps Lock
    expect(press('+', 'Equal', { ctrl: true, shift: true })).toBe('Mod++')
    expect(partsOf('Mod++')).toEqual({ mods: ['Mod'], key: '+' })
  })
  it('reads Alt and other alphabets by where the key is', () => {
    expect(press('Dead', 'KeyN', { alt: true }, true)).toBe('Alt+N')
    expect(press('©', 'KeyG', { alt: true }, true)).toBe('Alt+G')
    expect(press('т', 'KeyN')).toBe('N')
    expect(press('х', 'BracketLeft')).toBe('[')
  })
  it('types AltGr characters without their Ctrl and Alt', () => { expect(press('[', 'Digit8', { ctrl: true, alt: true, altGr: true })).toBe('[') })
  it('ignores a modifier on its own', () => { for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph']) expect(press(k, '')).toBeNull() })
  it('knows what is written properly', () => {
    for (const k of ['N', 'C T', '?', 'Mod+Shift+K', 'Mod++', 'F5', ', K']) expect(isKeys(k), k).toBe(true)
    for (const k of ['', 'n', 'C T X', 'Shift+Mod+K', 'Hyper+K', ' N', 'Mod+']) expect(isKeys(k), k).toBe(false)
  })
  it('says them for people', () => {
    expect(capsOf('Mod+Shift+K', false)).toEqual(['Ctrl', 'Shift', 'K'])
    expect(sayKeys('Mod+Shift+K', true)).toBe('⌘⇧K')
    expect(sayKeys('C T', false)).toBe('C then T')
  })
  it('tells what types text from what doesn’t', () => { expect(['N', 'Shift+N', '?', 'Alt+N', 'Mod+K', 'F6'].map(worksInText)).toEqual([false, false, false, true, true, true]) })
})

describe('the commands', () => {
  it('come with keys that can be pressed, and none twice', () => {
    expect(new Set(COMMANDS.map(c => c.id)).size).toBe(COMMANDS.length)
    for (const c of COMMANDS) for (const k of c.keys) { expect(isKeys(k), `${c.id} ${k}`).toBe(true); expect(refusal(k), `${c.id} ${k}`).toBeNull() }
    expect(resolve({}).lost).toEqual([])
  })
  it('never need Shift with a number or a sign: that types another sign, and is never read as those keys', () => {
    const strokes = COMMANDS.flatMap(c => c.keys).flatMap(strokesOf).map(partsOf)
    expect(strokes.filter(s => s.mods.includes('Shift') && /^[^A-Z]$/.test(s.key))).toEqual([])
  })
  it('all have one', () => { expect(COMMANDS.filter(c => !c.keys.length).map(c => c.id)).toEqual([]) })
})

describe('conflicts', () => {
  const at = (id: string) => COMMAND.get(id)!, now = () => resolve({}).bindings
  it('are the same keys, or one the start of the other', () => {
    expect([clash('C', 'C T'), clash('C T', 'C'), clash('C T', 'C T'), clash('C', 'Shift+C'), clash('C N', 'C T')]).toEqual([true, true, true, false, false])
  })
  it('let a page have what works anywhere, but not the start of a list', () => {
    expect(conflicts(at('project.tasks'), 'N', at('new.task'), 'N')).toBe(false)
    expect(conflicts(at('project.tasks'), 'C', at('new.task'), 'C T')).toBe(true)
    expect(conflicts(at('project.tasks'), 'S', at('task.status'), 'S')).toBe(true) // the task’s panel is open over the project
    expect(conflicts(at('project.tasks'), 'U', at('data.upload'), 'U')).toBe(false) // never open together
  })
  it('a page inside a project can’t have the project’s own keys', () => {
    for (const id of ['folder.work', 'repo.code', 'doc.next', 'api.send']) expect(conflicts(at('project.tasks'), 'U', at(id), 'U'), id).toBe(true)
    expect(conflicts(at('project.tasks'), '3', at('calendar.list'), '3')).toBe(false) // the calendar isn’t in a project
    expect(conflicts(at('folder.changes'), 'V C', at('repo.commits'), 'V C')).toBe(false) // one tab or the other
  })
  it('replacing takes the keys from the other', () => {
    const next = replaceKeys({}, now(), { id: 'new.note', was: 'C N', keys: 'N' })
    expect(next).toEqual({ 'new.note': ['N'], 'new.task': ['C T'] })
    expect(resolve(next).lost).toEqual([])
  })
  it('replacing with the start of many takes all of those', () => {
    const next = replaceKeys({}, now(), { id: 'theme', was: 'Shift+D', keys: 'C' }), { bindings, lost } = resolve(next)
    expect(lost).toEqual([])
    expect(bindings.get('new.task')).toEqual(['N'])
    expect(bindings.get('new.note')).toEqual([])
  })
  it('swapping trades them, unless there is nothing to give back', () => {
    const next = swapKeys({}, now(), { id: 'new.note', was: 'C N', keys: 'C D' })!
    expect(next).toEqual({ 'new.note': ['C D'], 'new.doc': ['C N'] })
    expect(swapKeys({}, now(), { id: 'new.note', was: null, keys: 'C D' })).toBeNull()
    expect(swapKeys({}, now(), { id: 'theme', was: 'Shift+D', keys: 'C' })).toBeNull()
    // “G” for a page’s own keys would be the start of every “Go to”.
    expect(takenBy(now(), 'project.tasks', 'G').length).toBeGreaterThan(20)
  })
  it('a command’s own shorter keys make way for its longer ones', () => {
    expect(replaceKeys({ theme: [';'] }, resolve({ theme: [';'] }).bindings, { id: 'theme', was: null, keys: '; ;' })).toEqual({ theme: ['; ;'] })
  })
  it('after a sync the person’s own beat the ones that came, and the loser is told', () => {
    const { bindings, lost } = resolve({ theme: ['N'] })
    expect(bindings.get('theme')).toEqual(['N'])
    expect(bindings.get('new.task')).toEqual(['C T'])
    expect(lost).toEqual([{ id: 'new.task', keys: 'N', to: 'theme' }])
  })
  it('changing back to what it came with is no change', () => { expect(withKeys({ theme: ['Y'] }, { theme: ['Shift+D'] })).toEqual({}) })
})

describe('keeping them', () => {
  it('leaves out only what can’t be read, and keeps commands of a newer version', () => {
    expect(readStored({ keys: { theme: ['Y'], undo: 'x', sync: ['nope!'], 'later.thing': ['Q'], focus: null } })).toEqual({ theme: ['Y'], 'later.thing': ['Q'], focus: null })
    expect(readStored(null)).toEqual({})
  })
  it('remembers what was put back', () => {
    expect(toStore({ theme: ['Y'], sync: ['Q'] }, { sync: ['Q'] })).toEqual({ theme: null, sync: ['Q'] })
    expect(overridesOf({ theme: null, sync: [] })).toEqual({ sync: [] })
  })
  it('refuses keys the browser never gives', async () => { await expect(execute('shortcuts.set', { keys: { theme: ['Mod+T'] } })).rejects.toThrow(/browser keeps/) })
  it('merges two computers one command at a time, a reset included', async () => {
    await execute('shortcuts.set', { keys: { theme: ['Y'], sync: ['Q'] } })
    const base = (await shortcutsFile())!
    await execute('shortcuts.set', { keys: { sync: ['Q'] } })
    await takeShortcuts(base.replace('"Q"', '"J"'), base)
    expect(overridesOf((await getShortcuts()).keys)).toEqual({ sync: ['J'] })
  })
  it('go to another computer with the backup', async () => {
    await setUpBackup(client())
    await execute('shortcuts.set', { keys: { theme: ['Y'] } })
    await syncBackup(client())
    await newDevice()
    await setUpBackup(client())
    await syncBackup(client())
    expect(overridesOf((await getShortcuts()).keys)).toEqual({ theme: ['Y'] })
  })
  it('are the same in every workspace, the newest first', async () => {
    const other = await createWorkspace({ name: 'Work' })
    await execute('shortcuts.set', { keys: { theme: ['Y'] } })
    expect(await shareShortcuts(await getShortcuts())).toEqual([other.id])
    expect(await shareShortcuts(await getShortcuts())).toEqual([])
    const { kv } = databaseOf(other.id)
    expect((await kv.get(SHORTCUTS_KEY))?.value).toMatchObject({ keys: { theme: ['Y'] } })
    expect(await newerShortcuts()).toBeNull()
    await kv.put({ key: SHORTCUTS_KEY, value: { keys: { theme: ['J'] }, at: '2999-01-01T00:00:00.000Z' } })
    expect((await newerShortcuts())?.keys).toEqual({ theme: ['J'] })
  })
})

describe('running them', () => {
  it('every command that works anywhere does something', async () => {
    const { readFileSync } = await import('node:fs'), code = readFileSync('packages/kit/src/shortcuts/commands.tsx', 'utf8')
    const missing = COMMANDS.filter(c => c.scope === 'app' && !(c.id in moduleCommands) && !/^(go|settings)\./.test(c.id) && !new RegExp(`^  '?${c.id.replace(/[.]/g, '\\.')}'?:`, 'm').test(code))
    expect(missing.map(c => c.id)).toEqual([])
  })
  it('every settings page and page of the sidebar has one', async () => {
    const { NAV } = await import('@devflow/kit/routing/nav'), { SETTINGS_SECTIONS } = await import('@devflow/app/shell/settingsNav')
    expect(SETTINGS_SECTIONS.filter(s => !COMMAND.has(`settings.${s.id}`)).map(s => s.id)).toEqual([])
    expect(NAV.filter(n => !COMMAND.has(`go.${n.path}`)).map(n => n.path)).toEqual([])
  })
})
