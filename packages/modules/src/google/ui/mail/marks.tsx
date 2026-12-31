import { day, todayIso } from '@devflow/kit/data/format'
import type { ArtName } from '@devflow/ui'
import { isoDay } from '@devflow/kit/calendar/time'

export const BOXES: { id: string; label: string; google?: string; empty: string; art?: ArtName }[] = [
  { id: 'inbox', label: 'Inbox', google: 'INBOX', empty: 'Your inbox is empty', art: 'clear' }, { id: 'starred', label: 'Starred', google: 'STARRED', empty: 'Nothing is starred' },
  { id: 'sent', label: 'Sent', google: 'SENT', empty: 'You haven’t sent anything' }, { id: 'drafts', label: 'Drafts', google: 'DRAFT', empty: 'No drafts' },
  { id: 'all', label: 'All mail', empty: 'No mail' }, { id: 'spam', label: 'Spam', google: 'SPAM', empty: 'No spam', art: 'clear' }, { id: 'trash', label: 'Trash', google: 'TRASH', empty: 'The trash is empty', art: 'trash' },
]
export type Mark = 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'inbox'
const CHANGE: Record<Mark, { add?: string; remove?: string }> = { read: { remove: 'UNREAD' }, unread: { add: 'UNREAD' }, star: { add: 'STARRED' }, unstar: { remove: 'STARRED' }, archive: { remove: 'INBOX' }, inbox: { add: 'INBOX' } }
export const relabel = (labels: string[], as: Mark) => [...labels.filter(l => l !== CHANGE[as].remove && l !== CHANGE[as].add), ...(CHANGE[as].add ? [CHANGE[as].add!] : [])]
export const senderName = (s: string) => s.replace(/<[^>]*>/, '').replace(/^\s*"?|"?\s*$/g, '').trim() || s.replace(/[<>]/g, '')
export const address = (s: string) => /<([^>]+)>/.exec(s)?.[1] ?? s.trim()
export const when = (ms: number) => { const d = new Date(ms); return isoDay(d) === todayIso() ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : day(isoDay(d)) }
