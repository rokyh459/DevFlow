import { useEffect } from 'react'
import { Settings as SettingsIcon, Smartphone } from 'lucide-react'
import { useMedia } from '@devflow/kit/data/hooks'
import { Page } from '@devflow/kit/layout/Page'
import { href, navigate, settingsFloat, settingsOverLast, useRoute } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { SettingsNav } from './Nav'
import { SettingsPanel, useGo, useSettingsSection } from './Panel'
import { ThisPhonePanel } from './ThisPhone'

const PHONE_SECTION = { id: 'phone', label: 'On this phone', icon: Smartphone }

/** Settings where there is no room for its window. #/settings/backup, or #/settings/routine/planning for a part of one. The list of them beside it. */
export function Settings() {
  const { path } = useRoute(), { section, first, at } = useSettingsSection(path.slice(1).join('/'))
  const { go, again } = useGo(place => navigate(`settings/${place}`))
  // Room for a window: it goes over the page before this one (shell/settingsWindow.tsx).
  const narrow = useMedia('(max-width: 56rem)'), float = !narrow && settingsFloat(), place = path.slice(1).join('/')
  useEffect(() => { if (float) settingsOverLast(place || 'account') }, [float, place])
  if (float) return null
  // A phone's width (the side panel): a list of sections, each a page of its own.
  const crumbs = [{ label: 'Settings', href: href('settings') }]
  if (onPhone() && path[1] === PHONE_SECTION.id) return <Page title={PHONE_SECTION.label} crumbs={crumbs}><div className="set-main set-alone"><ThisPhonePanel /></div></Page>
  if (narrow && !section) return <Page title="Settings" icon={SettingsIcon}><SettingsNav pages go={go} extra={onPhone() ? [PHONE_SECTION] : undefined} /></Page>
  if (narrow) return <Page title={section!.label} crumbs={crumbs}><SettingsPanel alone section={section!.id} {...{ at, go, again }} /></Page>
  const current = section ?? first
  return (
    <Page title="Settings" icon={SettingsIcon}>
      <div className="set-layout"><SettingsNav current={current.id} go={go} /><SettingsPanel section={current.id} {...{ at, go, again }} /></div>
    </Page>
  )
}
