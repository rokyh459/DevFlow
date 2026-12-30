import { useLiveQuery } from 'dexie-react-hooks'
import { Bell } from 'lucide-react'
import { shared } from '@devflow/core/database/shared'
import { IconButton } from '@devflow/ui'
import { navigate, useRoute } from '@devflow/kit/routing/router'

/** The way to Notifications, with the unread count on it: in the sidebar, and in the popup's header (`size` 14 there). */
export function NotificationBell({ rail, size = 15, onOpen }: { rail?: boolean; size?: number; onOpen?: () => void }) {
  const unread = useLiveQuery(() => shared.notifications.where('read').equals(0).filter(n => !n.hidden).count(), []) ?? 0
  const here = useRoute().path[0] === 'notifications'
  const label = unread ? `Notifications, ${unread} unread` : 'Notifications'
  return (
    <IconButton small className="bell-btn" label={label} tooltipSide={rail ? 'right' : 'bottom'} data-current={here || undefined} onClick={() => { onOpen?.(); navigate('notifications') }}>
      <Bell size={size} />{unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </IconButton>
  )
}
