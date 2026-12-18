import type { Cal, CalEvent, DriveFile, Mail, MailThread } from '../../core/google/api'
import { isoDay, toEntry } from './calendar-time'

/* Stand-ins for what is read from Google (app/samples.ts says what they are for). Nothing of the person's own mail, files or calendar is ever kept for this. */
const SUBJECTS = ['Notes from the meeting', 'Your order is on its way', 'A question about the plan for next week', 'Welcome', 'The numbers of last month', 'Changes to our terms']
const TEXT = 'Thanks for sending this over. I read it and it looks good to me, there is only one thing I would change before it goes out to everyone.'
const now = Date.now()

export const THREADS: MailThread[] = Array.from({ length: 14 }, (_, i) => ({ id: `${i}`, subject: SUBJECTS[i % SUBJECTS.length], people: ['Someone Here'], date: now - i * 5 * 3_600_000, snippet: TEXT, count: 1, unread: i < 3, starred: false, draft: false, labels: ['INBOX'] }))
export const MAILS: Mail[] = [{ id: '0', threadId: '0', from: 'Someone Here <someone@example.com>', to: 'me@example.com', subject: SUBJECTS[0], date: new Date(now).toISOString(), snippet: TEXT, text: `Hello,\n\n${TEXT}\n\n${TEXT} ${TEXT}\n\nBest,\nSomeone`, labels: ['INBOX'] }]
export const CALS: Cal[] = ['My calendar', 'Family', 'Work'].map((summary, i) => ({ id: `${i}`, summary, primary: !i, selected: true, accessRole: 'owner' }))
const event = (day: string, hour: number, i: number): CalEvent => ({ id: `${day}-${hour}`, summary: SUBJECTS[i % SUBJECTS.length], start: { dateTime: `${day}T${hour}:00:00` }, end: { dateTime: `${day}T${hour + 1}:00:00` } })
export const EVENT: CalEvent = { ...event(isoDay(new Date()), 10, 0), description: TEXT }
/** One thing on about every second day. */
export const entries = (days: string[]) => days.flatMap((day, i) => (i % 2 ? [] : [toEntry(event(day, 9 + (i % 6), i), CALS[0])]))
export const DRIVE: DriveFile[] = SUBJECTS.map((name, i) => ({ id: `${i}`, name, mimeType: i < 2 ? 'application/vnd.google-apps.folder' : 'application/pdf', size: '12000', modifiedTime: new Date(now - i * 86_400_000).toISOString(), ownedByMe: true, capabilities: { canEdit: true } }))
export const DOC_TEXT = `# ${SUBJECTS[2]}\n\n${TEXT}\n\n## What comes first\n\n${TEXT} ${TEXT}\n\n- ${SUBJECTS[0]}\n- ${SUBJECTS[4]}\n- ${SUBJECTS[5]}\n\n## After that\n\n${TEXT} ${TEXT}`
export const TABS = [{ id: 0, title: 'Sheet1', rows: 100, columns: 8 }]
const ROWS = Array.from({ length: 16 }, (_, r) => ['Name of it', `${120 + r * 7}`, 'Open', `${(r * 37) % 90}`])
export const CELLS = { shown: ROWS, typed: ROWS }
