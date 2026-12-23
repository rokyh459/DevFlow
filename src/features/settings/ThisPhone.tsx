import { useEffect, useState } from 'react'
import { BatteryCharging, Bell, Clock, Smartphone } from 'lucide-react'
import { ago } from '../../app/format'
import { PHONE, usePhoneState } from '../../app/thisPhone'
import { getLocal } from '../../core/session'
import { Button } from '../../ui'
import { SetGroup, SetRow, SetSection } from './parts'

/** Makers whose phones stop apps by a list of their own, beside Android's. */
const STRICT = /xiaomi|redmi|poco|oppo|realme|vivo|oneplus|huawei|honor|samsung|tecno|infinix|itel/i

/** Settings on the phone: whether Android lets reminders and syncing work with the app closed. */
export function ThisPhonePanel() {
  const state = usePhoneState(), [checked, setChecked] = useState<number | null>(null)
  useEffect(() => { void getLocal<number | null>('devflow_phone_checked', null).then(setChecked) }, [state])
  if (!state) return null
  const ask = (what: Parameters<NonNullable<typeof PHONE.current>['ask']>[0]) => () => void PHONE.current?.ask(what)
  return (
    <SetSection id="phone" title="On this phone" description="What Android lets DevFlow do while it is closed.">
      <SetGroup>
        <SetRow icon={<Bell size={16} />} on={state.notifications} title="Notifications" hint={state.notifications ? 'Allowed.' : 'Not allowed, so reminders can’t reach you.'}>
          <Button size="s" onClick={ask('notifications')}>{state.notifications ? 'Change' : 'Allow'}</Button>
        </SetRow>
        <SetRow icon={<BatteryCharging size={16} />} on={state.background} title="Work in the background" hint={state.background ? 'Allowed: DevFlow syncs about every 15 minutes.' : 'Held back to save battery, so syncing may come late.'}>
          {!state.background && <Button size="s" onClick={ask('background')}>Allow</Button>}
        </SetRow>
        {STRICT.test(state.maker) && <SetRow icon={<Smartphone size={16} />} title={`${state.maker[0].toUpperCase()}${state.maker.slice(1)}’s own battery settings`} hint="If reminders stay away, open the app’s page, turn on Autostart if it is there, and set Battery to unrestricted.">
          <Button size="s" onClick={ask('app')}>Open</Button>
        </SetRow>}
        <SetRow icon={<Clock size={16} />} title="Last background sync" hint={checked ? ago(new Date(checked).toISOString()) : 'None yet with the app closed.'} />
      </SetGroup>
    </SetSection>
  )
}
