import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { BatteryCharging, Bell, ChevronLeft, House, ListChecks, MonitorSmartphone, Settings as SettingsIcon } from 'lucide-react'
import { shared } from '../database/shared'
import { Button, ButtonLink, EmptyState, IconButton } from '../ui'
import { goBack, href, navigate, useBack, useRoute } from './router'
import { useRecord } from './hooks'
import { usePhoneState, PHONE } from './thisPhone'
import { Page } from './Shell'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

/* The Android app's frame: three tabs at the bottom, the workspace and settings at the top (docs/mobile-app-handoff.md). */

const TABS = [
  { path: 'home', label: 'Overview', icon: House },
  { path: 'routine', label: 'Routine', icon: ListChecks },
  { path: 'notifications', label: 'Notifications', icon: Bell },
] as const
const isTab = (path: string[]) => path.length <= 1 && TABS.some(t => t.path === (path[0] ?? 'home'))

/** What the phone shows; the rest is work for the computer. */
export const onThePhone = ([section = 'home', page, tab]: string[]) =>
  section === 'routine' ? !page || page === 'run' : section === 'projects' ? !tab || tab === 'tasks' || tab === 'roadmap' : section === 'inbox' ? !page : ['home', 'notifications', 'settings', 'open'].includes(section)

export function PhoneTabs() {
  // A project and a task without one are opened from Overview, so they are under it; settings are under none.
  const at = useRoute().path[0] ?? 'home', section = at === 'projects' || at === 'inbox' ? 'home' : at, on = TABS.findIndex(t => t.path === section)
  const unread = useLiveQuery(() => shared.notifications.where('read').equals(0).filter(n => !n.hidden).count(), []) ?? 0
  return (
    <nav className="phone-tabs" aria-label="Main" data-on={on < 0 ? undefined : on}>
      <span className="phone-tabs-pill" aria-hidden="true" />
      {TABS.map(({ path, label, icon: Icon }) => {
        const count = path === 'notifications' ? unread : 0
        return (
          <a key={path} href={href(path)} aria-current={section === path ? 'page' : undefined} aria-label={count ? `${label}, ${count} unread` : label}>
            <span className="phone-tab-icon"><Icon size={22} strokeWidth={1.9} aria-hidden="true" />{count > 0 && <span className="bell-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}</span>
            <span className="phone-tab-label" aria-hidden="true"><span>{label}</span></span>
          </a>
        )
      })}
    </nav>
  )
}

/** The start of a page's header: the workspace on a tab, the way back on what is opened from one. */
export function PhoneLead() {
  const { path } = useRoute(), back = useBack()
  if (isTab(path)) return <WorkspaceSwitcher rail />
  return <IconButton label="Back" className="phone-back" onClick={() => (back ? goBack() : navigate('home'))}><ChevronLeft size={22} /></IconButton>
}
export function PhoneSettings() {
  return isTab(useRoute().path) ? <a className="phone-settings" href={href('settings')} aria-label="Settings"><SettingsIcon size={20} strokeWidth={1.8} aria-hidden="true" /></a> : null
}

const ASKED_KEY = 'devflow-phone-asked'
/** On Overview until it is answered: without this many phones stop syncing an app that isn't open. */
export function BackgroundAsk() {
  const state = usePhoneState(), [asked, setAsked] = useState(() => !!localStorage.getItem(ASKED_KEY))
  if (asked || !state || state.background) return null
  const done = () => { localStorage.setItem(ASKED_KEY, '1'); setAsked(true) }
  return (
    <div className="notice"><BatteryCharging size={16} /><div><strong>Let DevFlow work in the background</strong><br />So your phone stays in sync and reminders are right while the app is closed.
      <div className="notice-actions"><Button size="s" variant="primary" onClick={() => { void PHONE.current?.ask('background'); done() }}>Allow</Button><Button size="s" variant="ghost" onClick={done}>Not now</Button></div></div></div>
  )
}

/** A link to a page that isn't on the phone, from a notification or an overview card. */
export function OnTheComputer() {
  const { path, params } = useRoute(), project = useRecord('project', path[0] === 'projects' ? path[1] : undefined)
  // An issue or a pull request can be read on GitHub.
  const pr = params.get('pr'), number = pr ?? params.get('issue'), web = project?.repo && path[2] === 'github' ? `https://github.com/${project.repo}${number ? `/${pr ? 'pull' : 'issues'}/${number}` : ''}` : null
  return (
    <Page title="On your computer" icon={MonitorSmartphone}>
      <EmptyState art="missing" title="This page is on your computer" actions={<>{web && <ButtonLink variant="primary" href={web} target="_blank" rel="noreferrer">Open on GitHub</ButtonLink>}<ButtonLink variant={web ? 'ghost' : 'primary'} href={href('home')}>Go to Overview</ButtonLink></>}>
        The phone has your overview, projects, routine and notifications. Open DevFlow in Chrome or the desktop app for this one.
      </EmptyState>
    </Page>
  )
}
