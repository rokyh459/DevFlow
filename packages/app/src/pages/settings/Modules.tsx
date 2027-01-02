import { useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bot, Bug, CheckSquare, ChevronDown, Code2, Database, FileText, Flag, FolderGit2, FolderKanban, Github, GraduationCap, Handshake, KeyRound, Mail, Repeat, Rocket, ScanSearch, StickyNote,
  Webhook, type LucideIcon, Wallet } from 'lucide-react'
import { act } from '@devflow/kit/data/hooks'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { plural } from '@devflow/kit/data/format'
import { GROUPS, MODULE, MODULES, partsOf } from '@devflow/core/modules/catalog'
import { alsoOn, type Choices, choicesOf, getChoices, goesWith, PRESETS, presetNow, resolve } from '@devflow/core/modules/flags'
import { can, type Ability } from '@devflow/core/platform/can'
import type { ModuleDef } from '@devflow/core/modules/types'
import { RadioGroup, Switch } from '@devflow/ui'
import { SetGroup, SetNote, SetRow, SetSection } from '@devflow/ui/SettingRows'

const ICON: Record<string, LucideIcon> = {
  projects: FolderKanban, tasks: CheckSquare, roadmap: Flag, handoffs: Handshake, deployments: Rocket, notes: StickyNote, docs: FileText, snippets: Code2, skills: GraduationCap,
  routine: Repeat, expenses: Wallet, passwords: KeyRound, github: Github, google: Mail, data: Database, api: Webhook, local: FolderGit2, agents: Bot, inspect: ScanSearch, capture: Bug,
}
const listed = new Intl.ListFormat('en'), either = new Intl.ListFormat('en', { type: 'disjunction' })
const names = (ids: string[]) => listed.format(ids.map(id => MODULE.get(id)!.label))

function set(def: ModuleDef, on: boolean, choices: Choices) {
  const change = (ids: string[]) => act('modules.set', { choices: Object.fromEntries(ids.map(id => [id, on])) })
  // What it needs comes on with it: without that the switch would do nothing.
  if (on) return void change([def.id, ...alsoOn(def.id, choices)])
  const others = goesWith(def.id, choices)
  if (!others.length) return void change([def.id])
  confirmAction(`Turn off ${def.label}?`, `${names(others)} ${others.length === 1 ? 'needs' : 'need'} it and will be off too. Everything you made stays, and comes back when you turn ${others.length === 1 ? 'it' : 'them'} on again.`, `Turn off ${def.label}`, () => change([def.id]))
}

/** Every module, with a switch, and its parts under it. */
export function ModulesPanel() {
  const choices = useLiveQuery(getChoices, [])
  if (!choices) return null
  const on = resolve(choices)
  return (
    <SetSection id="modules" title="Modules" description="What you made with one stays when it is off.">
      <RadioGroup legend="Start from" variant="cards" columns={3} value={presetNow(choices) ?? ''} onChange={id => void act('modules.set', { choices: choicesOf(PRESETS.find(p => p.id === id)!) })}
        options={PRESETS.map(p => ({ value: p.id, label: p.label, description: p.about }))} />
      {GROUPS.map(g => (
        <SetGroup key={g} title={g}>{MODULES.filter(m => m.group === g).map(m => <Module key={m.id} def={m} on={on} choices={choices} />)}</SetGroup>
      ))}
      <SetNote>These choices are for this workspace. They are backed up, so your other computers follow.</SetNote>
    </SetSection>
  )
}

/** Why the website doesn't have it. The choice stays as it is: the person's computers have the same. */
const NOT_HERE: Record<Ability, string> = {
  helper: 'Not in the browser. Needs the extension or the desktop app.', anyHost: 'Not in the browser. Needs the extension or the desktop app.',
  recordTabs: 'Needs the extension.', google: 'Not in the browser yet.', toolbar: 'Not in the browser.', whenClosed: 'Not in the browser.',
}
/** Left on by the person, but something it needs is off. */
function why(def: ModuleDef, on: ReadonlySet<string>, choices: Choices) {
  if (def.asks && !can(def.asks)) return NOT_HERE[def.asks]
  if (on.has(def.id) || choices[def.id] === false) return null
  const needs = (def.needs ?? []).filter(n => !on.has(n))
  return needs.length ? `Off, because it needs ${names(needs)}.` : def.oneOf && !def.oneOf.some(m => on.has(m)) ? `Off, because it needs ${either.format(def.oneOf.map(id => MODULE.get(id)!.label))}.` : null
}

function Module({ def, on, choices }: { def: ModuleDef; on: ReadonlySet<string>; choices: Choices }) {
  const [open, setOpen] = useState(false), id = useId()
  const Icon = ICON[def.id], parts = partsOf(def.id), active = on.has(def.id), off = parts.filter(p => choices[p.id] === false).length
  return (
    <SetRow icon={<Icon size={16} />} on={active} title={def.label} hint={why(def, on, choices) ?? def.about}
      below={parts.length > 0 && active && (
        <>
          <button type="button" className="mod-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            {plural(parts.length, 'part')}{off > 0 && `, ${off} off`}<ChevronDown size={14} aria-hidden="true" />
          </button>
          <div id={id} className="mod-parts" data-open={open || undefined} ref={el => { if (el) el.inert = !open }}>
            <div>{parts.map(p => (
              <div key={p.id} className="mod-part">
                <div className="set-text"><div className="set-title">{p.label}</div><p className="set-hint">{why(p, on, choices) ?? p.about}</p></div>
                <Switch label={p.label} checked={on.has(p.id)} onChange={v => set(p, v, choices)} />
              </div>
            ))}</div>
          </div>
        </>
      )}>
      <Switch label={def.label} checked={active} disabled={!!def.asks && !can(def.asks)} onChange={v => set(def, v, choices)} />
    </SetRow>
  )
}
