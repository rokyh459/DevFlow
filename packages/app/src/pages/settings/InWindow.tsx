import { useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { loadFlags } from '@devflow/core/modules/flags'
import { openSettings, useRoute } from '@devflow/kit/routing/router'
import { Button, cx, ScrollArea, WindowPanel } from '@devflow/ui'
import { SETTINGS_HEIGHT } from '../../shell/settingsHeight'
import { SettingsNav } from './Nav'
import { SettingsPanel, useGo, useSettingsSection } from './Panel'

/** Settings in its window: the list with the search on the left, one page of it on the right. Only that page scrolls. */
export function InWindow() {
  // In the dock it isn't in the address: it stays where it was.
  const asked = useRoute().params.get('settings'), last = useRef(asked)
  // A window isn't drawn again with the page: it hears by itself that a module was turned on or off.
  useLiveQuery(loadFlags, [])
  // Opened at something, keys keep working as shortcuts; opened to look around, they search.
  const [atFirst] = useState(asked === 'account')
  if (asked) last.current = asked
  const { section, first, at } = useSettingsSection(last.current ?? undefined), { go: open, again } = useGo(openSettings), current = section ?? first
  // Where there is only room for one of the two (settings.css).
  const [list, setList] = useState(atFirst), go = (place: string) => { setList(false); open(place) }
  return (
    <WindowPanel label="Settings" name={`Settings: ${current.label}`} className="set-window" bare width={960} height={SETTINGS_HEIGHT}>
      <ScrollArea className={cx('set-window-side', list && 'shown')} innerClassName="set-window-list" focusable={false}><SettingsNav current={current.id} focus={atFirst} go={go} /></ScrollArea>
      <ScrollArea className={cx('set-window-main', !list && 'shown')} innerClassName="set-window-page" focusable={false}><Button size="s" variant="ghost" className="set-window-back" icon={<ChevronLeft size={15} />} onClick={() => setList(true)}>All settings</Button>
        <SettingsPanel section={current.id} {...{ at, go, again }} /></ScrollArea>
    </WindowPanel>
  )
}
