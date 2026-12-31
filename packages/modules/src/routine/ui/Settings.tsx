import { isOn } from '@devflow/core/modules/flags'
import { useSettingsPlace } from '@devflow/kit/settings/place'
import { Segmented } from '@devflow/ui'
import { SetSection } from '@devflow/ui/SettingRows'
import { DaySettings } from './settings/Day'
import { ROUTINE_FINDS } from './settings/find'
import { FocusTimerSettings } from './settings/FocusTimer'
import { JournalSettings } from './settings/Journal'
import { PlanningSettings } from './settings/Planning'

const TABS = [
  { id: 'day', label: 'Day', module: 'routine', panel: DaySettings },
  { id: 'planning', label: 'Planning', module: 'routine.plan', panel: PlanningSettings },
  { id: 'journal', label: 'Journal', module: 'routine.journal', panel: JournalSettings },
  { id: 'timer', label: 'Focus timer', module: 'routine.timer', panel: FocusTimerSettings },
] as const

/** How the person's day works. A tab for each part of the routine that is on; the address says which, or a setting on it. */
export function RoutinePanel() {
  const { at, go } = useSettingsPlace()
  const items = ROUTINE_FINDS.filter(f => isOn(f.module)).flatMap(f => f.items), tabs = TABS.filter(t => isOn(t.module))
  const asked = items.find(i => i.id === at)?.tab ?? at, tab = tabs.find(t => t.id === asked) ?? tabs[0]
  return (
    <SetSection id="routine" title="Routine" views={tabs.length > 1 && <Segmented size="s" label="Part of the routine" value={tab.id}
      options={tabs.map(t => ({ value: t.id, label: t.label }))} onChange={id => go(`routine/${id}`)} />}>
      <tab.panel key={tab.id} more={items.filter(i => i.tab === tab.id && i.more).length} />
    </SetSection>
  )
}
