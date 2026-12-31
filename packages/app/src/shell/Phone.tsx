import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { BatteryCharging, MonitorSmartphone } from 'lucide-react'
import { shared } from '@devflow/core/database/shared'
import { Button, ButtonLink, EmptyState } from '@devflow/ui'
import { href, useRoute } from '@devflow/kit/routing/router'
import { useRecord } from '@devflow/kit/data/hooks'
import { usePhoneState, PHONE } from '@devflow/kit/routing/thisPhone'
import { Page } from '@devflow/kit/layout/Page'
import { TABS } from '@devflow/kit/layout/PhoneHead'
import { shows } from '@devflow/core/modules/flags'

/* The Android app's frame: three tabs at the bottom, the workspace and settings at the top. */

/** What the phone shows; the rest is work for the computer. */
export const onThePhone = ([section = 'home', page, tab]: string[]) =>
  section === 'routine' ? !page || page === 'run' : section === 'projects' ? !tab || tab === 'tasks' || tab === 'roadmap' : section === 'inbox' ? !page : ['home', 'notifications', 'settings', 'open'].includes(section)

export function PhoneTabs() {
  // A project and a task without one are opened from Overview, so they are under it; settings are under none.
  const at = useRoute().path[0] ?? 'home', section = at === 'projects' || at === 'inbox' ? 'home' : at, tabs = TABS.filter(t => shows('pages', t.path)), on = tabs.findIndex(t => t.path === section)
  const unread = useLiveQuery(() => shared.notifications.where('read').equals(0).filter(n => !n.hidden).count(), []) ?? 0
  return (
    <nav className="phone-tabs" aria-label="Main" data-count={tabs.length} data-on={on < 0 ? undefined : on}>
      <span className="phone-tabs-pill" aria-hidden="true" />
      {tabs.map(({ path, label, icon: Icon }) => {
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

const ASKED_KEY = 'devflow-phone-asked'
/** On Overview until it is answered: without this many phones stop syncing an app that isn't open. */
export function BackgroundAsk() {
  const state = usePhoneState(), [asked, setAsked] = useState(() => !!localStorage.getItem(ASKED_KEY))
  if (asked || !state || state.background || !state.checks.on) return null
  const done = () => { localStorage.setItem(ASKED_KEY, '1'); setAsked(true) }
  return (
    <div className="notice"><BatteryCharging size={16} /><div><strong>Let DevFlow work in the background</strong><br />Keeps sync and reminders on time.
      <div className="notice-actions"><Button size="s" variant="primary" onClick={() => { void PHONE.current?.ask('background'); done() }}>Allow</Button><Button size="s" variant="ghost" onClick={done}>Not now</Button></div></div></div>
  )
}

/** A link to a page that isn't on the phone, from a notification or an overview card. */
export function OnTheComputer() {
  const { path, params } = useRoute(), project = useRecord('project', path[0] === 'projects' ? path[1] : undefined)
  // An issue or a pull request can be read on GitHub.
  const pr = params.get('pr'), number = pr ?? params.get('issue'), web = project?.repo && path[2] === 'github' ? `https://github.com/${project.repo}${number ? `/${pr ? 'pull' : 'issues'}/${number}` : ''}` : null
  // An event or a mail, in Google's own app or page.
  const google = path[0] !== 'google' ? null : path[1] === 'gmail' ? { name: 'Gmail', url: `https://mail.google.com/mail/${params.get('mail') ? `#all/${params.get('mail')}` : ''}` } : path[1] === 'calendar' ? { name: 'Google Calendar', url: 'https://calendar.google.com/calendar/' } : null
  const there = web ? { name: 'GitHub', url: web } : google
  return (
    <Page title="On your computer" icon={MonitorSmartphone}>
      <EmptyState art="missing" title="This page is on your computer" actions={<>{there && <ButtonLink variant="primary" href={there.url} target="_blank" rel="noreferrer">Open {google ? 'in' : 'on'} {there.name}</ButtonLink>}<ButtonLink variant={there ? 'ghost' : 'primary'} href={href('home')}>Go to Overview</ButtonLink></>}>
        Open this one in Chrome or the desktop app.
      </EmptyState>
    </Page>
  )
}
