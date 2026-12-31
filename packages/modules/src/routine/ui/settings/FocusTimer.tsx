import { Coffee, ListChecks, Repeat, Timer } from 'lucide-react'
import { SetGroup, SetMore, SetRow } from '@devflow/ui/SettingRows'
import { Pick, SwitchRow, useRoutineSettings } from './parts'

const LENGTHS = [
  { id: 'work', label: 'Work', icon: Timer, of: [15, 20, 25, 30, 45, 50, 60, 90] },
  { id: 'short', label: 'Short break', icon: Coffee, of: [3, 5, 10, 15] },
  { id: 'long', label: 'Long break', icon: Coffee, of: [10, 15, 20, 30, 45] },
] as const

export function FocusTimerSettings({ more }: { more: number }) {
  const { prefs: { focus }, set, reset } = useRoutineSettings()
  const on = (patch: object) => set({ focus: patch })
  return <>
    <SetGroup>
      {LENGTHS.map(({ id, label, icon: Icon, of }) => (
        <SetRow key={id} id={`timer-${id}`} icon={<Icon size={16} />} title={label} onReset={reset(label, `focus.${id}`)}>
          <Pick label={label} value={focus[id]} of={[...of]} onChange={n => on({ [id]: n })} />
        </SetRow>
      ))}
    </SetGroup>
    <SetMore count={more}>
      <SetGroup>
        <SetRow id="timer-rounds" icon={<Repeat size={16} />} title="Rounds before a long break" onReset={reset('Rounds before a long break', 'focus.rounds')}>
          <Pick label="Rounds before a long break" unit="" value={focus.rounds} of={[2, 3, 4, 5, 6]} onChange={rounds => on({ rounds })} />
        </SetRow>
        <SwitchRow id="timer-auto-break" icon={<Coffee size={16} />} title="Start breaks by themselves" onReset={reset('Start breaks by themselves', 'focus.autoBreak')}
          checked={focus.autoBreak} onChange={autoBreak => on({ autoBreak })} />
        <SwitchRow id="timer-auto-work" icon={<Timer size={16} />} title="Start work after a break" onReset={reset('Start work after a break', 'focus.autoWork')}
          checked={focus.autoWork} onChange={autoWork => on({ autoWork })} />
        <SwitchRow id="timer-auto-step" icon={<ListChecks size={16} />} title="Start steps by themselves" hint="In a guided run" onReset={reset('Start steps by themselves', 'focus.autoStep')}
          checked={focus.autoStep} onChange={autoStep => on({ autoStep })} />
      </SetGroup>
    </SetMore>
  </>
}
