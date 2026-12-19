import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AppWindow, Bell, BellOff, Github, LayoutGrid, Moon, Pencil, Play, Plug, Puzzle, Volume2, type LucideIcon } from 'lucide-react'
import { getKV } from '../../database/db'
import { execute } from '../../core/actions/registry'
import { KINDS, SOURCE_LABEL, SOURCES, type KindDef, type NotifySource } from '../../core/notify/catalog'
import { kindOn, kindPopup } from '../../core/notify/gate'
import { customSounds, isCustom, playSound, SOUND_LABEL, SOUND_NAMES, type CustomSound, type SoundId } from '../../core/notify/sounds'
import { DEFAULT_PREFS, PREFS_KEY, readPrefs, type NotifyPrefs } from '../../core/notify/prefs'
import type { PrefsPatch } from '../../core/notify/actions'
import { SERVICES } from '../../core/google/config'
import { useGoogle } from '../../app/google'
import { useProjects } from '../../app/hooks'
import { useUi } from '../../app/state'
import { href } from '../../app/router'
import { IconButton, Segmented, Select, Switch, TimeField } from '../../ui'
import { SetGroup, SetNote, SetRow } from './parts'
import { openSoundEditor } from './SoundEditor'

/*
 * One switch for everything and how it reaches you, then a card per source with two boxes per kind: listed in
 * DevFlow, and a popup too. What is under a switch that is off stays visible but can't be changed, so the person sees what they'd get back.
 */

export const usePrefs = (): NotifyPrefs => useLiveQuery(async () => readPrefs(await getKV(PREFS_KEY, {})), []) ?? DEFAULT_PREFS

export const changePrefs = (patch: PrefsPatch) =>
  execute('notify.prefs.update', patch).catch(e => useUi.getState().toast({ text: (e as Error).message, tone: 'error' }))

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const LEADS = [0, 5, 10, 15, 30, 60, 120, 240, 1440].map(m => ({ value: String(m), label: m === 0 ? 'When it starts' : m < 60 ? `${m} min before` : m === 1440 ? 'A day before' : `${m / 60} h before` }))

export function NotificationSettings() {
  const prefs = usePrefs()
  const google = useGoogle()
  const projects = (useProjects() ?? []).filter(p => !p.deletedAt)
  const off = !prefs.enabled

  return (
    <>
      <SetGroup>
        <SetRow className="set-lead" icon={prefs.enabled ? <Bell size={16} /> : <BellOff size={16} />} on={prefs.enabled} title="Notifications" hint={prefs.enabled ? 'DevFlow tells you about what you turn on below.' : 'Nothing is sent or listed. Your choices below are kept.'}>
          <Switch label="All notifications" checked={prefs.enabled} onChange={v => changePrefs({ enabled: v })} />
        </SetRow>
        <fieldset className="set-fieldset" disabled={off}>
          <SetRow icon={<AppWindow size={16} />} title="Popups" hint={prefs.popups ? 'Your system’s notifications, even when DevFlow is closed.' : 'Off: everything is only listed in DevFlow.'}>
            <Switch label="Popups" checked={prefs.popups} onChange={v => changePrefs({ popups: v })} />
          </SetRow>
          <SoundRow prefs={prefs} off={off} />
          <SetRow icon={<Puzzle size={16} />} title="Number on the toolbar icon" hint="Unread notifications, and agents waiting for you.">
            <Segmented size="s" label="What the toolbar icon counts" value={prefs.badge} onChange={v => changePrefs({ badge: v })}
              options={[{ value: 'all', label: 'All unread' }, { value: 'high', label: 'Important' }, { value: 'off', label: 'None' }]} />
          </SetRow>
          <QuietRow prefs={prefs} />
        </fieldset>
      </SetGroup>

      {SOURCES.map(source => <SourceCard key={source} source={source} prefs={prefs} connected={google?.services ?? []} />)}

      {projects.length > 0 && <fieldset className="set-fieldset" disabled={off}>
        <SetGroup title={<>Projects <span className="set-group-about">Mute one and nothing from it is sent or listed.</span></>}>
          {projects.map(p => {
            const muted = prefs.mutedProjects.includes(p.id)
            return (
              <SetRow key={p.id} title={p.name} hint={muted ? 'Muted' : 'Its tasks, repo and mail can notify you.'}>
                <Switch label={`Notifications from ${p.name}`} checked={!muted} onChange={v => changePrefs({ muteProject: { id: p.id, muted: !v } })} />
              </SetRow>
            )
          })}
        </SetGroup>
      </fieldset>}
      <SetNote>These settings are in your backup, so every computer you sign in on uses them. What was sent is kept on each computer for 30 days.</SetNote>
    </>
  )
}

const ADD = '__add'

/** On or off, and which: the system's own, one of DevFlow's, or a file of one's own; each can be heard before choosing. */
function SoundRow({ prefs, off }: { prefs: NotifyPrefs; off: boolean }) {
  const mine = useLiveQuery(customSounds, []) ?? []
  const use = (s: CustomSound) => changePrefs({ soundName: `custom:${s.id}` })
  const muted = off || !prefs.popups
  const current = mine.find(m => `custom:${m.id}` === prefs.soundName)
  // One whose file hasn't come from the backup yet: the system's sound plays meanwhile.
  const value: SoundId = isCustom(prefs.soundName) && !current ? 'system' : prefs.soundName
  const system = value === 'system'
  const play = (id: SoundId, name: string) => ({ label: `Play “${name}”`, icon: <Play size={13} />, keepOpen: true, run: () => void playSound(id) })
  const options = [
    ...SOUND_NAMES.map(n => ({ value: n as string, label: SOUND_LABEL[n], group: 'DevFlow', actions: n === 'system' ? undefined : [play(n, SOUND_LABEL[n])] })),
    ...mine.map(m => ({ value: `custom:${m.id}`, label: m.name, group: 'Your own', actions: [play(`custom:${m.id}`, m.name), { label: `Edit “${m.name}”`, icon: <Pencil size={13} />, run: () => openSoundEditor(m, use) }] })),
    { value: ADD, label: 'Add your own…', group: 'Your own' },
  ]
  return (
    <SetRow className="set-sound" icon={<Volume2 size={16} />} title="Sound"
      hint={system ? 'When a popup appears, if your system plays one.' : current ? 'Your own, from your backup.' : 'When a popup appears, instead of your system’s.'}>
      {prefs.sound && <>
        <IconButton small label={system ? 'Your system decides this sound' : 'Play it'} disabled={muted || system} onClick={() => playSound(value)}><Play size={13} /></IconButton>
        <Select label="Which sound" value={value} options={options} disabled={muted}
          onChange={v => {
            if (!v) return
            if (v === ADD) return openSoundEditor(null, use)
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
    <SetRow icon={<Moon size={16} />} title="Quiet hours" hint={q.on ? 'No popups then. Notifications are still listed in DevFlow.' : 'No popups at night, or whenever you choose.'}
      below={q.on && (
        <div className="quiet-hours">
          <TimeField label="Quiet from" value={q.from} onChange={v => v && changePrefs({ quiet: { from: v } })} />
          <span className="muted">to</span>
          <TimeField label="Quiet until" value={q.to} onChange={v => v && changePrefs({ quiet: { to: v } })} />
          <div className="quiet-days" role="group" aria-label="Days">
            {DAYS.map((d, i) => <button key={i} type="button" className="day-toggle" aria-pressed={q.days.includes(i)} aria-label={DAY_NAMES[i]} title={DAY_NAMES[i]} onClick={() => toggleDay(i)}>{d}</button>)}
          </div>
        </div>
      )}>
      <Switch label="Quiet hours" checked={q.on} onChange={v => changePrefs({ quiet: { on: v } })} />
    </SetRow>
  )
}

const ABOUT: Record<NotifySource, string> = {
  app: 'Agents, due dates and the backup.',
  github: 'Your GitHub inbox, and what happens in your projects’ repos.',
  google: 'The Google services you connected.',
}

const missingFor = (def: KindDef, connected: string[]) => !!def.needs && !connected.includes(def.needs) && !(def.needs === 'drive' && connected.includes('docs'))

/**
 * One card per source: its switch in the header, then its kinds under their group's heading, each off, listed in
 * DevFlow, or a popup too. A group's own options (how early, which mail) follow its kinds.
 */
const SOURCE_ICON: Record<NotifySource, LucideIcon> = { app: LayoutGrid, github: Github, google: Plug }

function SourceCard({ source, prefs, connected }: { source: NotifySource; prefs: NotifyPrefs; connected: string[] }) {
  const on = prefs.sources[source]
  const kinds = KINDS.filter(k => k.source === source)
  const groups = [...new Set(kinds.map(k => k.group))]
  const Icon = SOURCE_ICON[source]
  return (
    <section className="nt-card" aria-labelledby={`nt-${source}`} data-off={!prefs.enabled || !on || undefined}>
      <header className="nt-card-head">
        <span className="nt-card-icon" aria-hidden="true"><Icon size={18} /></span>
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
            {kinds.filter(k => k.group === g).map(k => <KindRow key={k.kind} def={k} prefs={prefs} connected={connected} />)}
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

function KindRow({ def, prefs, connected }: { def: KindDef; prefs: NotifyPrefs; connected: string[] }) {
  const missing = missingFor(def, connected)
  const level: Level = !kindOn(prefs, def.kind) ? 'off' : kindPopup(prefs, def.kind) ? 'popup' : 'list'
  const set = (v: Level) => changePrefs({ kinds: { [def.kind]: { on: v !== 'off', popup: v === 'popup' } } })
  return (
    <SetRow title={def.label} className={missing ? 'set-row-missing' : undefined}
      hint={missing ? <><a href={href('settings/connections')}>Connect {SERVICES[def.needs!].label}</a> to get these.</> : def.hint}>
      {!missing && <Segmented size="s" label={def.label} value={level} options={LEVELS} onChange={set} />}
    </SetRow>
  )
}

function GroupOptions({ group, prefs, connected }: { group: string; prefs: NotifyPrefs; connected: string[] }) {
  const option = (title: string, hint: string, control: React.ReactNode) => <SetRow key={title} className="nt-option" title={title} hint={hint}>{control}</SetRow>
  if (group === 'Due dates') return <>
    {option('Tasks due at a time', 'How long before it you hear about it.', <Select label="Before a task is due" value={String(prefs.dueLead)} options={LEADS} onChange={v => v && changePrefs({ dueLead: Number(v) })} />)}
    {option('Tasks and milestones due on a day', 'The time you hear about them that morning.', <TimeField label="Morning reminder" value={prefs.dueMorning} onChange={v => v && changePrefs({ dueMorning: v })} />)}
  </>
  if (group === 'Calendar' && connected.includes('calendar'))
    return option('How early', 'How long before an event starts.', <Select label="Before an event" value={String(prefs.calendarLead)} options={LEADS.filter(l => Number(l.value) <= 120)} onChange={v => v && changePrefs({ calendarLead: Number(v) })} />)
  if (group === 'Gmail' && connected.includes('gmail'))
    return option('Which mail', 'Project labels are the DevFlow/… labels mail gets when you put it in a project.', <Segmented size="s" label="Which new mail" value={prefs.gmail} onChange={v => changePrefs({ gmail: v })}
      options={[{ value: 'important', label: 'Important' }, { value: 'projects', label: 'Projects' }, { value: 'inbox', label: 'All' }]} />)
  return null
}
