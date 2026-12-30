import { useState } from 'react'
import { Bell, CalendarClock, HardDrive, Repeat } from 'lucide-react'
import { Card, CardHeader, Segmented, Switch } from '@devflow/ui'
import { SetGroup, SetIcon, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { Section } from './parts'

const TABS = ['Day', 'Planning', 'Journal', 'Focus timer'].map(label => ({ value: label, label }))

/** The icon as a raised key (.key-icon) in the places it is used: beside a title, in a card's head, in rows, on and off. */
export function Icons() {
  const [tab, setTab] = useState('Day'), [on, setOn] = useState(true)
  return (
    <Section id="ds-icons" title="Icons" description="Beside a title or in front of a row. Flat means off.">
      <SetIcon.Provider value={<Repeat size={18} />}>
        <SetSection id="sandbox" title="Routine" views={<Segmented size="s" label="Parts" value={tab} options={TABS} onChange={setTab} />}>
          <SetGroup>
            <SetRow icon={<HardDrive size={16} />} title="Back up every day" on={on}><Switch label="Back up every day" checked={on} onChange={setOn} /></SetRow>
            <SetRow icon={<CalendarClock size={16} />} title="The week starts on" />
          </SetGroup>
        </SetSection>
      </SetIcon.Provider>
      <Card><CardHeader icon={<Bell size={18} />} title="Notifications" description="3 new" /></Card>
    </Section>
  )
}
