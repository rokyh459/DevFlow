import React, { useEffect, useMemo, useRef, useState } from 'react'
import { moduleSettings } from '@devflow/kit/registry/registry'
import { lazyOf } from '@devflow/kit/registry/slots'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { SettingsPlace } from '@devflow/kit/settings/place'
import { SetIcon, SetJump, SetSection } from '@devflow/ui/SettingRows'
import { screens } from '../../backend'
import { SETTINGS_SECTIONS, settingsPlace } from '../../shell/settingsNav'
import { findsNow, sectionsNow } from '../../shell/settingsSearch'
import { AppearancePanel } from './Appearance'
import { ModulesPanel } from './Modules'
import { NotificationSettings } from './Notifications'
import { ShortcutsPanel } from './Shortcuts'
import { Storage } from './Storage'
import { TrashPanel } from './Trash'
import { WorkspacePanel } from './Workspace'

/** A module's section is on its way: the picture from before a reload stays until it is in. */
function HoldSnapshot() { useHoldSnapshot(true); return null }
/** The backend's sections: their code comes with this page's, so going from one section to another shows nothing in between. */
const ready = (panel: Promise<React.ComponentType>) => React.lazy(() => panel.then(C => ({ default: C })))
const PANELS: Record<string, React.ComponentType> = {
  workspace: WorkspacePanel, appearance: AppearancePanel, modules: ModulesPanel, shortcuts: ShortcutsPanel, trash: TrashPanel,
  notifications: () => <SetSection id="notifications" title="Notifications"><NotificationSettings /></SetSection>,
  storage: () => <SetSection id="storage" title="Storage"><Storage /></SetSection>,
  account: ready(screens.settings.account()), backup: ready(screens.settings.backup()),
}

/** The page a place is on, or the first one when it isn't there (its module is off). */
export function useSettingsSection(place: string | undefined) {
  const { section, at } = settingsPlace(place ?? ''), sections = sectionsNow()
  return { section: sections.find(s => s.id === section), first: sections.find(s => s.id === 'account')!, at }
}

/** What a page of Settings shows. Going to a setting brings it into view and marks it, also when it was gone to just before. */
export function SettingsPanel({ section, at, go, again, alone }: { section: string; at?: string; go: (place: string) => void; /** Another each time something is gone to. */ again: number; alone?: boolean }) {
  const Panel = moduleSettings[section] ? lazyOf(moduleSettings[section]) : PANELS[section], main = useRef<HTMLDivElement>(null), n = useRef(0)
  const jump = useMemo(() => (at ? { id: at, more: findsNow().find(f => f.section === section && f.id === at)?.more, n: ++n.current } : null), [section, at, again])
  const place = useMemo(() => ({ at, go }), [at, go])
  const Icon = SETTINGS_SECTIONS.find(s => s.id === section)?.icon
  // Another section starts at its top.
  useEffect(() => {
    let box = main.current?.parentElement ?? null
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    box?.scrollTo({ top: 0 })
  }, [section])
  return (
    <div className={alone ? 'set-main set-alone' : 'set-main'} ref={main}>
      <SettingsPlace.Provider value={place}><SetJump.Provider value={jump}>
        <SetIcon.Provider value={Icon && <Icon size={18} />}><React.Suspense fallback={<HoldSnapshot />}><Panel /></React.Suspense></SetIcon.Provider>
      </SetJump.Provider></SettingsPlace.Provider>
    </div>
  )
}

/** `again` for SettingsPanel, and a `go` that raises it. */
export function useGo(to: (place: string) => void) {
  const [again, setAgain] = useState(0), last = useRef(to)
  last.current = to
  return { again, go: useMemo(() => (place: string) => { setAgain(n => n + 1); last.current(place) }, []) }
}
