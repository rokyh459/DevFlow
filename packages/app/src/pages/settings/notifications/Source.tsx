import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Github, LayoutGrid, Pencil, Plug, type LucideIcon } from 'lucide-react'
import { SERVICES } from '@devflow/core/google/config'
import { shows } from '@devflow/core/modules/flags'
import { KINDS, SOURCE_LABEL, type KindDef, type NotifySource } from '@devflow/core/notify/catalog'
import { kindOn, kindPopup } from '@devflow/core/notify/gate'
import type { NotifyPrefs } from '@devflow/core/notify/prefs'
import { customSounds, isCustom, playSound, SOUND_LABEL, type CustomSound, type SoundId } from '@devflow/core/notify/sounds'
import { changePrefs } from '@devflow/kit/data/notifyPrefs'
import { href } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { IconButton, Segmented, Select, Switch, TimeField } from '@devflow/ui'
import { SetRow, useSetting } from '@devflow/ui/SettingRows'
import { openSoundEditor } from '../SoundEditor'
import { openSoundImport } from '../SoundImport'
import { ADD, ADD_MANY, PlayButton, soundOptions, usePlaying } from './sounds'

const LEADS = [0, 5, 10, 15, 30, 60, 120, 240, 1440].map(m => ({ value: String(m), label: m === 0 ? 'When it starts' : m < 60 ? `${m} min before` : m === 1440 ? 'A day before' : `${m / 60} h before` }))

const ABOUT: Record<NotifySource, string> = {
  app: '',
  github: '',
  google: 'The Google services you connected.',
}

const missingFor = (def: KindDef, connected: string[]) => !!def.needs && !connected.includes(def.needs) && !(def.needs === 'drive' && connected.includes('docs'))

/**
 * One card per source: its switch in the header, then its kinds under their group's heading, each off, listed in
 * DevFlow, or a popup too. A group's own options (how early, which mail) follow its kinds.
 */
const SOURCE_ICON: Record<NotifySource, LucideIcon> = { app: LayoutGrid, github: Github, google: Plug }

export function SourceCard({ source, prefs, connected }: { source: NotifySource; prefs: NotifyPrefs; connected: string[] }) {
  const mine = useLiveQuery(customSounds, []) ?? [], here = useSetting<HTMLElement>(`notify-${source}`)
  const on = prefs.sources[source]
  const kinds = KINDS.filter(k => k.source === source && shows('kinds', k.kind) && !(onPhone() && k.needs === 'drive'))
  if (!kinds.length) return null
  const groups = [...new Set(kinds.map(k => k.group))]
  const Icon = SOURCE_ICON[source]
  return (
    <section {...here} className="nt-card" aria-labelledby={`nt-${source}`} data-off={!prefs.enabled || !on || undefined}>
      <header className="nt-card-head">
        <span className="key-icon nt-card-icon" aria-hidden="true"><Icon size={18} /></span>
        <div className="set-text">
          <h3 className="set-title" id={`nt-${source}`}>{SOURCE_LABEL[source]}</h3>
          <p className="set-hint">{ABOUT[source]}</p>
        </div>
        <Switch label={`${SOURCE_LABEL[source]} notifications`} checked={on} disabled={!prefs.enabled} onChange={v => changePrefs({ sources: { [source]: v } })} />
      </header>
      <fieldset className="nt-body" disabled={!prefs.enabled || !on}>
        {groups.map(g => (
          <div key={g} className="nt-group" role="group" aria-label={g}>
            <div className="nt-group-name"><span>{g}</span><GroupCount kinds={kinds.filter(k => k.group === g)} prefs={prefs} connected={connected} /></div>
            {kinds.filter(k => k.group === g).map(k => <KindRow key={k.kind} def={k} prefs={prefs} connected={connected} mine={mine} />)}
            <GroupOptions group={g} prefs={prefs} connected={connected} />
          </div>
        ))}
      </fieldset>
    </section>
  )
}

/** How many of a group's kinds are on: "2 of 3 on". */
function GroupCount({ kinds, prefs, connected }: { kinds: KindDef[]; prefs: NotifyPrefs; connected: string[] }) {
  const usable = kinds.filter(k => !missingFor(k, connected))
  if (!usable.length) return null
  const on = usable.filter(k => kindOn(prefs, k.kind)).length
  return <span className="nt-group-count">{on === usable.length ? 'All on' : on === 0 ? 'All off' : `${on} of ${usable.length} on`}</span>
}

type Level = 'off' | 'list' | 'popup'
const LEVELS: { value: Level; label: string }[] = [{ value: 'off', label: 'Off' }, { value: 'list', label: 'Listed' }, { value: 'popup', label: 'Popup' }]

function KindRow({ def, prefs, connected, mine }: { def: KindDef; prefs: NotifyPrefs; connected: string[]; mine: CustomSound[] }) {
  const missing = missingFor(def, connected)
  const level: Level = !kindOn(prefs, def.kind) ? 'off' : kindPopup(prefs, def.kind) ? 'popup' : 'list'
  const set = (v: Level) => changePrefs({ kinds: { [def.kind]: { on: v !== 'off', popup: v === 'popup' } } })
  // A sound only plays with a popup, and not at all while Sound is off for everything.
  const sounding = level === 'popup' && prefs.popups && prefs.sound
  return (
    <SetRow title={def.label} className={missing ? 'set-row-missing' : undefined}
      hint={missing ? <><a href={href('settings/connections')}>Connect {SERVICES[def.needs!].label}</a> to get these.</> : def.hint}>
      {!missing && sounding && !onPhone() && <KindSound def={def} prefs={prefs} mine={mine} />}
      {!missing && <Segmented size="s" label={def.label} value={level} options={LEVELS} onChange={set} />}
    </SetRow>
  )
}

const MAIN = 'default'
const soundName = (id: SoundId, mine: CustomSound[]) => (isCustom(id) ? mine.find(m => `custom:${m.id}` === id)?.name ?? 'Your own' : SOUND_LABEL[id as keyof typeof SOUND_LABEL])

/**
 * A kind's own popup sound, made like the main Sound row: hear it, pick it, edit it if it's your own. Besides every
 * sound there, the main one (the Sound setting above) or none.
 */
function KindSound({ def, prefs, mine }: { def: KindDef; prefs: NotifyPrefs; mine: CustomSound[] }) {
  const own = prefs.kinds[def.kind]?.sound
  // One of the person's own whose file hasn't come from the backup yet plays the main sound meanwhile.
  const value = own && isCustom(own) && !mine.some(m => `custom:${m.id}` === own) ? MAIN : own ?? MAIN
  const heard: SoundId | null = value === 'off' ? null : value === MAIN ? prefs.soundName : value as SoundId
  const current = mine.find(m => `custom:${m.id}` === value)
  const pick = (sound: SoundId | 'off' | typeof MAIN) => changePrefs({ kinds: { [def.kind]: { sound } } })
  const use = (s: CustomSound) => pick(`custom:${s.id}`)
  // The main row's list, after the two choices only a kind has.
  const options = [
    { value: MAIN, label: 'Main sound', description: `The one set above: ${soundName(prefs.soundName, mine)}` },
    { value: 'off', label: 'Silent', description: 'The popup makes no sound' },
    ...soundOptions(mine, use, usePlaying()),
  ]
  return (
    <span className="nt-sound">
      <PlayButton id={heard} label={heard === 'system' ? 'Your system decides this sound' : value === 'off' ? 'Silent' : 'Play it'} />
      <Select size="s" label={`Sound for “${def.label}”`} value={value} options={options}
        onChange={v => {
          if (!v) return
          if (v === ADD) return openSoundEditor(null, use)
          if (v === ADD_MANY) return openSoundImport()
          pick(v as SoundId | 'off' | typeof MAIN)
          if (v !== 'off') void playSound(v === MAIN ? prefs.soundName : v as SoundId)
        }} />
      {current && <IconButton small label="Edit your sound" onClick={() => openSoundEditor(current, use)}><Pencil size={13} /></IconButton>}
    </span>
  )
}

function GroupOptions({ group, prefs, connected }: { group: string; prefs: NotifyPrefs; connected: string[] }) {
  const option = (title: string, hint: string, control: React.ReactNode) => <SetRow key={title} className="nt-option" title={title} hint={hint}>{control}</SetRow>
  if (group === 'Due dates') return <>
    {option('Tasks due at a time', '', <Select label="Before a task is due" value={String(prefs.dueLead)} options={LEADS} onChange={v => v && changePrefs({ dueLead: Number(v) })} />)}
    {option('Tasks and milestones due on a day', '', <TimeField required label="Morning reminder" value={prefs.dueMorning} onChange={v => v && changePrefs({ dueMorning: v })} />)}
  </>
  if (group === 'Calendar' && connected.includes('calendar'))
    return option('How early', 'How long before an event starts.', <Select label="Before an event" value={String(prefs.calendarLead)} options={LEADS.filter(l => Number(l.value) <= 120)} onChange={v => v && changePrefs({ calendarLead: Number(v) })} />)
  if (group === 'Gmail' && connected.includes('gmail'))
    return option('Which mail', '', <Segmented size="s" label="Which new mail" value={prefs.gmail} onChange={v => changePrefs({ gmail: v })}
      options={[{ value: 'important', label: 'Important' }, { value: 'projects', label: 'Projects' }, { value: 'inbox', label: 'All' }]} />)
  return null
}
