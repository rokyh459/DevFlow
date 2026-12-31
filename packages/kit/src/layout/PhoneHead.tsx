import { Bell, ChevronLeft, House, ListChecks, Settings as SettingsIcon } from 'lucide-react'
import { IconButton } from '@devflow/ui'
import { goBack, href, navigate, useBack, useRoute } from '../routing/router'
import { WorkspaceSwitcher } from '../workspace/WorkspaceSwitcher'

/** The phone's tabs, at the bottom of its frame (app/Phone.tsx). */
export const TABS = [
  { path: 'home', label: 'Overview', icon: House },
  { path: 'routine', label: 'Routine', icon: ListChecks },
  { path: 'notifications', label: 'Notifications', icon: Bell },
] as const
const isTab = (path: string[]) => path.length <= 1 && TABS.some(t => t.path === (path[0] ?? 'home'))

/** The start of a page's header: the workspace on a tab, the way back on what is opened from one. */
export function PhoneLead() {
  const { path } = useRoute(), back = useBack()
  if (isTab(path)) return <WorkspaceSwitcher rail />
  return <IconButton label="Back" className="phone-back" onClick={() => (back ? goBack() : navigate('home'))}><ChevronLeft size={22} /></IconButton>
}
export function PhoneSettings() {
  return isTab(useRoute().path) ? <a className="phone-settings" href={href('settings')} aria-label="Settings"><SettingsIcon size={20} strokeWidth={1.8} aria-hidden="true" /></a> : null
}
