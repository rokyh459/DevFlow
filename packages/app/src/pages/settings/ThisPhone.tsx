import { useEffect, useState } from 'react'
import { BatteryCharging, Bell, Clock, Repeat, RefreshCw, Smartphone, Timer, Wifi } from 'lucide-react'
import { ago } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { PHONE, usePhoneState, type Checks } from '@devflow/kit/routing/thisPhone'
import { getLocal } from '@devflow/core/session'
import { Button, Select, Switch } from '@devflow/ui'
import { Fold } from '@devflow/ui/Fold'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'

/** Makers whose phones stop apps by a list of their own, beside Android's. */
const STRICT = /xiaomi|redmi|poco|oppo|realme|vivo|oneplus|huawei|honor|samsung|tecno|infinix|itel/i
/** Minutes. Android starts nothing more often than the first by itself. */
const EVERY = [[15, '15 minutes'], [30, '30 minutes'], [60, 'hour'], [180, '3 hours'], [360, '6 hours']] as const

/** Settings on the phone: what DevFlow does with the app closed, and whether Android lets it. */
export function ThisPhonePanel() {
  const state = usePhoneState(), [checked, setChecked] = useState<number | null>(null)
  // Shown as chosen at once; what was there before comes back if it can't be saved.
  const [chosen, setChosen] = useState<Checks | null>(null)
  useEffect(() => { void getLocal<number | null>('devflow_phone_checked', null).then(setChecked) }, [state])
  if (!state) return null
  const ask = (what: Parameters<NonNullable<typeof PHONE.current>['ask']>[0]) => () => void PHONE.current?.ask(what)
  const checks = chosen ?? state.checks
  const choose = (change: Partial<Checks>) => {
    const next = { ...checks, ...change }
    setChosen(next)
    PHONE.current?.choose(next).catch(e => { setChosen(checks); useUi.getState().toast({ text: `Not saved: ${(e as Error).message}`, tone: 'error' }) })
  }
  return (
    <SetSection id="phone" title="On this phone">
      <SetGroup title="Background">
        <SetRow icon={<RefreshCw size={16} />} on={checks.on} title="Run in the background" hint={checks.on ? 'Syncs and looks for news with the app closed.' : 'Off. Syncs when you open the app; reminders still ring.'}>
          <Switch label="Run in the background" checked={checks.on} onChange={on => choose({ on })} />
        </SetRow>
        <Fold open={checks.on} className="set-more">
          <SetRow icon={<Repeat size={16} />} on={checks.keep} title="Keep running" hint="Checks every 5 minutes. Android shows a notification all the time, and it uses more battery.">
            <Switch label="Keep running" checked={checks.keep} onChange={keep => choose({ keep })} />
          </SetRow>
          <Fold open={!checks.keep} className="set-more">
            <SetRow icon={<Timer size={16} />} title="How often" hint="Android may wait a little longer to save battery.">
              <Select searchable={false} label="How often" value={String(checks.every)} options={EVERY.map(([m, label]) => ({ value: String(m), label: `Every ${label}` }))} onChange={v => v && choose({ every: Number(v) })} />
            </SetRow>
          </Fold>
          <SetRow icon={<Wifi size={16} />} on={checks.wifi} title="Only on Wi-Fi" hint="With the app closed, mobile data isn’t used.">
            <Switch label="Only on Wi-Fi" checked={checks.wifi} onChange={wifi => choose({ wifi })} />
          </SetRow>
        </Fold>
        <SetRow icon={<Clock size={16} />} title="Last background sync" hint={checked ? ago(new Date(checked).toISOString()) : 'None yet with the app closed.'} />
      </SetGroup>
      <SetGroup title="What Android allows">
        <SetRow icon={<Bell size={16} />} on={state.notifications} title="Notifications" hint={state.notifications ? 'Allowed.' : 'Not allowed'}>
          <Button size="s" onClick={ask('notifications')}>{state.notifications ? 'Change' : 'Allow'}</Button>
        </SetRow>
        <SetRow icon={<BatteryCharging size={16} />} on={state.background} title="Work without battery limits" hint={state.background ? 'Allowed.' : 'Limited, so syncing may be late'}>
          {!state.background && <Button size="s" onClick={ask('background')}>Allow</Button>}
        </SetRow>
        {STRICT.test(state.maker) && <SetRow icon={<Smartphone size={16} />} title={`${state.maker[0].toUpperCase()}${state.maker.slice(1)}’s own battery settings`} hint="No reminders? Turn on Autostart and set Battery to unrestricted.">
          <Button size="s" onClick={ask('app')}>Open</Button>
        </SetRow>}
      </SetGroup>
    </SetSection>
  )
}
