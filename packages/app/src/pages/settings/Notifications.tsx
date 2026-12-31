import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AppWindow, Bell, BellOff, Moon, Pencil, Puzzle, Volume2 } from 'lucide-react'
import type { PrefsPatch } from '@devflow/core/notify/actions'
import { SOURCES } from '@devflow/core/notify/catalog'
import { DEFAULT_PREFS, type NotifyPrefs } from '@devflow/core/notify/prefs'
import { customSounds, isCustom, playSound, type CustomSound, type SoundId } from '@devflow/core/notify/sounds'
import { can, POPUPS } from '@devflow/core/platform/can'
import { useProjects } from '@devflow/kit/data/hooks'
import { changePrefs, usePrefs } from '@devflow/kit/data/notifyPrefs'
import { useGoogle } from '@devflow/kit/google/google'
import { onPhone } from '@devflow/kit/routing/surface'
import { PHONE } from '@devflow/kit/routing/thisPhone'
import { resetSetting } from '@devflow/kit/settings/reset'
import { IconButton, Segmented, Select, Switch, TimeField } from '@devflow/ui'
import { SetGroup, SetMore, SetRow } from '@devflow/ui/SettingRows'
import { SourceCard } from './notifications/Source'
import { ADD, ADD_MANY, PlayButton, soundOptions, usePlaying } from './notifications/sounds'
import { openSoundEditor } from './SoundEditor'
import { openSoundImport } from './SoundImport'

/*
 * One switch for everything and how it reaches you, then a card per source with two boxes per kind: listed in
 * DevFlow, and a popup too. What is under a switch that is off stays visible but can't be changed, so the person sees what they'd get back.
 */

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function NotificationSettings() {
  const prefs = usePrefs()
  const google = useGoogle()
  const projects = (useProjects() ?? []).filter(p => !p.deletedAt)
  const off = !prefs.enabled

  return (
    <>
      <SetGroup>
        <SetRow id="notifications" className="set-lead" icon={prefs.enabled ? <Bell size={16} /> : <BellOff size={16} />} on={prefs.enabled} title="Notifications">
          <Switch label="All notifications" checked={prefs.enabled} onChange={v => changePrefs({ enabled: v })} />
        </SetRow>
        <fieldset className="set-fieldset" disabled={off}>
          <PopupsRow prefs={prefs} />
          <SoundRow prefs={prefs} off={off} />
          <QuietRow prefs={prefs} />
        </fieldset>
      </SetGroup>
      <SetMore>
        {!onPhone() && can('toolbar') && <fieldset className="set-fieldset" disabled={off}><SetGroup>
          <SetRow id="toolbar-number" icon={<Puzzle size={16} />} title="Number on the toolbar icon" hint="Unread, and agents waiting"
            onReset={prefs.badge === DEFAULT_PREFS.badge ? undefined : back('The number on the toolbar icon', { badge: DEFAULT_PREFS.badge }, { badge: prefs.badge })}>
            <Segmented size="s" label="What the toolbar icon counts" value={prefs.badge} onChange={v => changePrefs({ badge: v })}
              options={[{ value: 'all', label: 'All unread' }, { value: 'high', label: 'Important' }, { value: 'off', label: 'None' }]} />
          </SetRow>
        </SetGroup></fieldset>}
        {SOURCES.filter(s => !onPhone() || s !== 'google' || PHONE.current?.google).map(source => <SourceCard key={source} source={source} prefs={prefs} connected={google?.services ?? []} />)}
        {projects.length > 0 && <fieldset className="set-fieldset" disabled={off}>
          <SetGroup id="notify-projects" title="Projects">
            {projects.map(p => {
              const muted = prefs.mutedProjects.includes(p.id)
              return (
                <SetRow key={p.id} title={p.name} hint={muted ? 'Muted' : ''}>
                  <Switch label={`Notifications from ${p.name}`} checked={!muted} onChange={v => changePrefs({ muteProject: { id: p.id, muted: !v } })} />
                </SetRow>
              )
            })}
          </SetGroup>
        </fieldset>}
      </SetMore>
    </>
  )
}

const back = (name: string, usual: PrefsPatch, now: PrefsPatch) => resetSetting(name, () => changePrefs(usual), () => changePrefs(now))

/** On the website the browser is asked first, from the switch: it only asks after a click, and only once. */
function PopupsRow({ prefs }: { prefs: ReturnType<typeof usePrefs> }) {
  const [allowed, setAllowed] = useState(() => POPUPS.current?.state() ?? 'granted')
  const on = prefs.popups && allowed === 'granted'
  const change = async (v: boolean) => {
    if (v && allowed !== 'granted') { await POPUPS.current?.ask(); const now = POPUPS.current?.state() ?? 'granted'; setAllowed(now); if (now !== 'granted') return }
    changePrefs({ popups: v })
  }
  return (
    <SetRow id="popups" icon={<AppWindow size={16} />} title="Popups" hint={allowed === 'denied' ? 'Blocked by your browser. Allow notifications for this site there first.' : can('whenClosed') ? undefined : 'While DevFlow is open in a tab.'}>
      <Switch label="Popups" checked={on} disabled={allowed === 'denied'} onChange={v => void change(v)} />
    </SetRow>
  )
}

/** On or off, and which: the system's own, one of DevFlow's, or a file of one's own; each can be heard before choosing. */
function SoundRow({ prefs, off }: { prefs: NotifyPrefs; off: boolean }) {
  const mine = useLiveQuery(customSounds, []) ?? []
  const use = (s: CustomSound) => changePrefs({ soundName: `custom:${s.id}` })
  const muted = off || !prefs.popups
  const current = mine.find(m => `custom:${m.id}` === prefs.soundName)
  // One whose file hasn't come from the backup yet: the system's sound plays meanwhile.
  const value: SoundId = isCustom(prefs.soundName) && !current ? 'system' : prefs.soundName
  const system = value === 'system'
  const options = soundOptions(mine, use, usePlaying())
  return (
    <SetRow id="sound" className="set-sound" icon={<Volume2 size={16} />} title="Sound"
      hint={onPhone() ? 'Change it in the phone’s settings.' : system ? 'The system’s sound.' : current ? 'Your own, from your backup.' : ''}
      onReset={muted || onPhone() || (prefs.sound && prefs.soundName === DEFAULT_PREFS.soundName) ? undefined
        : back('The sound', { sound: true, soundName: DEFAULT_PREFS.soundName }, { sound: prefs.sound, soundName: prefs.soundName })}>
      {prefs.sound && !onPhone() && <>
        <PlayButton id={value} label={system ? 'Your system decides this sound' : 'Play it'} disabled={muted} />
        <Select size="s" label="Which sound" value={value} options={options} disabled={muted}
          onChange={v => {
            if (!v) return
            if (v === ADD) return openSoundEditor(null, use)
            if (v === ADD_MANY) return openSoundImport()
            changePrefs({ soundName: v as SoundId }); void playSound(v as SoundId)
          }} />
        {current && <IconButton small label="Edit your sound" disabled={muted} onClick={() => openSoundEditor(current, use)}><Pencil size={13} /></IconButton>}
      </>}
      <Switch label="Sound" checked={prefs.sound} disabled={muted} onChange={v => changePrefs({ sound: v })} />
    </SetRow>
  )
}

function QuietRow({ prefs }: { prefs: NotifyPrefs }) {
  const q = prefs.quiet
  const toggleDay = (d: number) => changePrefs({ quiet: { days: q.days.includes(d) ? q.days.filter(x => x !== d) : [...q.days, d].sort() } })
  return (
    <SetRow id="quiet-hours" icon={<Moon size={16} />} title="Quiet hours"
      onReset={JSON.stringify(q) === JSON.stringify(DEFAULT_PREFS.quiet) ? undefined : back('Quiet hours', { quiet: DEFAULT_PREFS.quiet }, { quiet: q })}
      below={q.on && (
        <div className="quiet-hours">
          <TimeField required label="Quiet from" value={q.from} onChange={v => v && changePrefs({ quiet: { from: v } })} />
          <span className="muted">to</span>
          <TimeField required label="Quiet until" value={q.to} onChange={v => v && changePrefs({ quiet: { to: v } })} />
          <div className="quiet-days" role="group" aria-label="Days">
            {DAYS.map((d, i) => <button key={i} type="button" className="day-toggle" aria-pressed={q.days.includes(i)} aria-label={DAY_NAMES[i]} title={DAY_NAMES[i]} onClick={() => toggleDay(i)}>{d}</button>)}
          </div>
        </div>
      )}>
      <Switch label="Quiet hours" checked={q.on} onChange={v => changePrefs({ quiet: { on: v } })} />
    </SetRow>
  )
}
