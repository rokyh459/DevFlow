import { AlarmClock, BatteryMedium, NotebookPen, Smile } from 'lucide-react'
import { WEEKDAYS } from '@devflow/core/routine/schedule'
import { plural } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { Button, Select, Switch, TimeField } from '@devflow/ui'
import { SetGroup, SetMore, SetRow } from '@devflow/ui/SettingRows'
import { SwitchRow, useRoutineSettings } from './parts'

const questions = (kind: 'day' | 'week', now: string[]) => openForm({
  title: `Questions for a ${kind}`, submitLabel: 'Save', fields: [{ key: 'list', label: 'Questions', type: 'textarea', hint: 'One per line, up to 12', initial: now.join('\n') }],
  onSubmit: async v => {
    const list = [...new Set(v.list.split('\n').map(q => q.trim()).filter(Boolean))]
    await act('routine.prefs.update', { review: { [kind]: list } }, { quiet: true, throws: true })
  },
})

export function JournalSettings({ more }: { more: number }) {
  const { prefs: { review }, set, reset } = useRoutineSettings()
  const on = (patch: object) => set({ review: patch })
  return <>
    <SetGroup>
      <SetRow id="journal-day" icon={<AlarmClock size={16} />} title="Daily reminder" hint="Unless you already wrote" onReset={reset('Daily reminder', 'review.remindDay', 'review.dayAt')}>
        {review.remindDay && <TimeField required label="When to look back on the day" value={review.dayAt} onChange={dayAt => dayAt && on({ dayAt })} />}
        <Switch label="Daily reminder" checked={review.remindDay} onChange={remindDay => on({ remindDay })} />
      </SetRow>
      <SetRow id="journal-week" icon={<AlarmClock size={16} />} title="Weekly reminder" onReset={reset('Weekly reminder', 'review.remindWeek', 'review.weekday', 'review.weekAt')}>
        {review.remindWeek && <>
          <Select size="s" label="Which day to look back on the week" value={String(review.weekday)} options={[1, 2, 3, 4, 5, 6, 0].map(d => ({ value: String(d), label: WEEKDAYS[d] }))}
            onChange={v => v && on({ weekday: Number(v) })} />
          <TimeField required label="When to look back on the week" value={review.weekAt} onChange={weekAt => weekAt && on({ weekAt })} />
        </>}
        <Switch label="Weekly reminder" checked={review.remindWeek} onChange={remindWeek => on({ remindWeek })} />
      </SetRow>
    </SetGroup>
    <SetMore count={more}>
      <SetGroup>
        <SwitchRow id="journal-mood" icon={<Smile size={16} />} title="Ask for your mood" onReset={reset('Ask for your mood', 'review.mood')} checked={review.mood} onChange={mood => on({ mood })} />
        <SwitchRow id="journal-energy" icon={<BatteryMedium size={16} />} title="Ask for your energy" onReset={reset('Ask for your energy', 'review.energy')} checked={review.energy} onChange={energy => on({ energy })} />
        {(['day', 'week'] as const).map(kind => (
          <SetRow key={kind} id={`journal-${kind}-questions`} icon={<NotebookPen size={16} />} title={`Questions for a ${kind}`} hint={plural(review[kind].length, 'question')}
            onReset={reset(`Questions for a ${kind}`, `review.${kind}`)}><Button small onClick={() => questions(kind, review[kind])}>Edit</Button></SetRow>
        ))}
      </SetGroup>
    </SetMore>
  </>
}
