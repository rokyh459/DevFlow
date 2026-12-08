import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AtSign, Bell, Brain, CheckCheck, ShieldAlert, UserPlus } from 'lucide-react'
import { db, type AppNotification } from '../../database/db'
import { markRead, notificationHref } from '../../core/notifications'
import { Page, ago } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Avatar, Button, EmptyState, Skeleton } from '../../ui'

const ICONS: Record<AppNotification['kind'], React.ReactNode> = {
  assigned: <UserPlus size={14} />, mentioned: <AtSign size={14} />, focus: <Brain size={14} />, review: <ShieldAlert size={14} />,
}

export const useUnreadCount = () => {
  const ws = useUi(s => s.workspaceId)
  return useLiveQuery(() => (ws ? db.notifications.where('workspaceId').equals(ws).filter(n => !n.readAt).count() : 0), [ws]) ?? 0
}

/** Notifications: assignments, mentions, held-back repo changes and finished focus sessions, newest first. */
export function Notifications() {
  const ws = useUi(s => s.workspaceId)
  const list = useLiveQuery(() => (ws ? db.notifications.where('workspaceId').equals(ws).reverse().sortBy('at') : []), [ws])
  const unread = list?.filter(n => !n.readAt).length ?? 0

  return (
    <Page title="Notifications" subtitle="Things that need you: assignments, mentions and changes waiting for review."
      actions={unread > 0 && <Button icon={<CheckCheck size={14} />} onClick={() => ws && markRead(ws)}>Mark all read</Button>}>
      {!list ? <Skeleton /> : !list.length ? (
        <EmptyState icon={<Bell size={18} />} title="Nothing yet">
          When a teammate assigns you something or @mentions you, it shows up here after the next sync, and on your desktop.
        </EmptyState>
      ) : (
        <div className="rows" role="list">
          {list.slice(0, 200).map(n => (
            <div key={n.id} role="listitem" className={`row notification${n.readAt ? '' : ' unread'}`}>
              <a className="row-open" href={notificationHref(n)} onClick={() => ws && markRead(ws, [n.id])} aria-label={`${n.title}: ${n.body}`} />
              <span className="notification-icon" aria-hidden>{ICONS[n.kind]}</span>
              <div className="row-main notification-text">
                <span className="row-title">{n.title}</span>
                <span className="notification-body">{n.body}</span>
              </div>
              <div className="row-meta">
                {n.actor && <Avatar login={n.actor} />}
                <span>{ago(n.at)}</span>
                {!n.readAt && <span className="unread-dot" aria-label="Unread" />}
              </div>
            </div>
          ))}
        </div>
      )}
    </Page>
  )
}
