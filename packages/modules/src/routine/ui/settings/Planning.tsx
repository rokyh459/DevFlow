import { CalendarDays, Clock, ListChecks, Timer } from 'lucide-react'
import { Select, TimeField } from '@devflow/ui'
import { SetGroup, SetMore, SetRow } from '@devflow/ui/SettingRows'
import { Pick, SwitchRow, useRoutineSettings } from './parts'

const UNFINISHED = [{ value: 'ask', label: 'Ask me' }, { value: 'move', label: 'Move to today' }, { value: 'leave', label: 'Leave them' }]

export function PlanningSettings({ more }: { more: number }) {
  const { prefs: { plan }, set, reset } = useRoutineSettings()
  return <>
    <SetGroup>
      <SetRow id="working-hours" icon={<Clock size={16} />} title="Working hours" onReset={reset('Working hours', 'plan.from', 'plan.to')}>
        <TimeField required label="Working hours from" value={plan.from} onChange={from => from && set({ plan: { from } })} />
        <span className="muted">to</span>
        <TimeField required label="Working hours until" value={plan.to} onChange={to => to && set({ plan: { to } })} />
      </SetRow>
      <SetRow id="unfinished" icon={<ListChecks size={16} />} title="Unfinished tasks" onReset={reset('Unfinished tasks', 'plan.unfinished')}>
        <Select size="s" label="Unfinished tasks" value={plan.unfinished} options={UNFINISHED} onChange={v => v && set({ plan: { unfinished: v } })} />
      </SetRow>
    </SetGroup>
    <SetMore count={more}>
      <SetGroup>
        <SetRow id="block-length" icon={<Timer size={16} />} title="Usual length of a block" hint="Tasks with a size use their own." onReset={reset('Usual length of a block', 'plan.minutes')}>
          <Pick label="Usual length of a block" value={plan.minutes} of={[15, 30, 45, 60, 90, 120]} onChange={minutes => set({ plan: { minutes } })} />
        </SetRow>
        <SwitchRow id="plan-events" icon={<CalendarDays size={16} />} title="Show Google Calendar events" onReset={reset('Show Google Calendar events', 'plan.events')}
          checked={plan.events} onChange={events => set({ plan: { events } })} />
      </SetGroup>
    </SetMore>
  </>
}
