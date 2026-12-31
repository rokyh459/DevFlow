import { beforeEach, describe, expect, it } from 'vitest'
import { findSettings, findsNow } from '@devflow/app/shell/settingsSearch'
import { settingsPlace, SETTINGS_SECTIONS } from '@devflow/app/shell/settingsNav'
import { forgetFlags } from '@devflow/core/modules/flags'
import { registerModules } from '@devflow/kit/registry/registry'
import { settingsIn } from '@devflow/kit/settings/place'
import { PARTS } from '@devflow/modules/system/ui'
import { turn } from './support/modules'

registerModules(PARTS)
beforeEach(forgetFlags)

const first = (q: string) => findSettings(q)[0]?.place

describe('finding a setting', () => {
  it('knows each once, on a page there is', () => {
    const finds = findsNow(), places = finds.map(f => `${f.section}/${f.id}`)
    expect(new Set(places).size).toBe(places.length)
    expect(finds.filter(f => !SETTINGS_SECTIONS.some(s => s.id === f.section))).toEqual([])
  })
  it('goes by its name, its old name and what else it is called', () => {
    expect([first('working hours'), first('hours to plan'), first('dark'), first('snooze')]).toEqual(['routine/working-hours', 'routine/working-hours', 'appearance/theme', 'routine/snooze'])
    expect(findSettings('pomodoro').map(r => r.place)).toContain('routine/timer-work')
    expect(first('backup')).toBe('backup')
    expect([findSettings(' '), findSettings('nothing like it')]).toEqual([[], []])
  })
  it('leaves out what is off', async () => {
    await turn({ 'routine.plan': false })
    expect(findSettings('working hours')).toEqual([])
    await turn({ routine: false })
    expect(findsNow().filter(f => f.section === 'routine')).toEqual([])
  })
})

describe('where a setting is', () => {
  it('is a page, and a tab or a setting on it', () => { expect(settingsPlace('routine/planning')).toEqual({ section: 'routine', at: 'planning' }) })
  it('follows pages that became a part of another', () => {
    expect([settingsPlace('statuses'), settingsPlace('data'), settingsPlace('storage/trash')]).toEqual([{ section: 'workspace', at: 'statuses' }, { section: 'storage', at: 'your-data' }, { section: 'trash', at: undefined }])
  })
  it('is read from an address, and from nothing else', () => {
    expect(['settings', '#/settings', '#/settings/routine/planning', 'settings/docs?x=1', 'github/settings', 'settingsx'].map(settingsIn)).toEqual(['account', 'account', 'routine/planning', 'docs', null, null])
  })
})
