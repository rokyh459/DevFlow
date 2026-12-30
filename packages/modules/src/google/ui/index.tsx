import { CalendarDays, Mail } from 'lucide-react'
import type { GoogleService } from '@devflow/core/google/config'
import { onPhone } from '@devflow/kit/routing/surface'
import type { UiPart } from '@devflow/kit/registry/parts'

const connected = async (service: GoogleService, then: () => unknown) => (await import('@devflow/kit/forms/create')).withGoogle(service, then)

export const googleUi: UiPart = {
  pages: { google: () => import('./Google').then(m => m.Google) },
  settings: { connections: () => (onPhone() ? import('./PhoneSettings').then(m => m.PhoneConnections) : import('./Settings').then(m => m.ConnectionsPanel)) },
  settingsFind: [{ module: 'google', items: [
    { id: 'drive-files', section: 'connections', label: 'Files DevFlow can see in your Drive', find: 'google access permissions' },
    { id: 'google-dates', section: 'connections', label: 'Due dates and roadmap in Google Calendar', find: 'deadlines sync' },
    { id: 'google-attached', section: 'connections', label: 'Keep attached files in', find: 'google drive repo where' },
  ] }],
  commands: {
    'new.event': () => connected('calendar', () => import('./calendar/EventForm').then(m => m.newEvent())),
    'new.mail': () => connected('gmail', () => import('./Compose').then(m => m.compose())),
    'new.gdoc': () => connected('docs', () => import('./Files').then(m => m.newGoogleFile('doc'))),
    'new.gsheet': () => connected('docs', () => import('./Files').then(m => m.newGoogleFile('sheet'))),
  },
  windows: {
    'make-task': () => import('./links-ui'),
    'event-form': () => import('./calendar/EventForm'),
    compose: () => import('./Compose'),
  },
  details: [
    { module: 'google.calendar', param: 'event', label: 'Event', icon: CalendarDays, phone: true, also: { cal: 'primary' }, load: () => import('./calendar/EventDetail').then(m => ({ id, address }) => <m.EventDetail id={id} calendarId={address.cal} />) },
    { module: 'google.gmail', param: 'mail', label: 'Conversation', icon: Mail, load: () => import('./mail/Conversation').then(m => m.MailDetail) },
  ],
  projectTabs: [{ module: 'google', path: 'google', load: () => import('./ProjectGoogle').then(m => m.ProjectGoogleTab) }],
  overview: [{ module: 'google', load: () => import('./ProjectGoogle').then(m => m.ProjectGoogle) }],
  taskFacts: [{ module: 'google', load: () => import('./TaskGoogle').then(m => m.TaskGoogle) }],
  linkedFile: [{ module: 'google', load: () => import('./LinkedFile').then(m => m.LinkedFile) }],
  online: [{ module: 'google', load: () => Promise.all([import('./search'), import('@devflow/core/google/auth')]).then(async ([m, auth]) => m.googleSources(await auth.getGoogle())) }],
}
