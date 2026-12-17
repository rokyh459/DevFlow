import type { Milestone, Project } from './schemas'
import { taskKey } from './plan'

export type Locatable = 'task' | 'note' | 'doc' | 'milestone'

/**
 * Where something is, said so that an agent can find it: what it is, the project and milestone it is in, and the one
 * call that reads it in full. `title` is what to call it when the record has none of its own (a note).
 */
export function locationPrompt(type: Locatable, record: { id: string; title: string; number?: number | null; sourceUrl?: string | null }, { project, milestone, title }: { project?: Project | null; milestone?: Milestone | null; title?: string }): string {
  const key = type === 'task' && record.number && project ? taskKey({ number: record.number }, project) : null
  return [
    `This is about a ${type} in DevFlow:`,
    [`${type[0].toUpperCase()}${type.slice(1)}: ${key ? `${key} ` : ''}“${record.title || title || 'Untitled'}”`,
      `Project: ${project ? `${project.name} (${project.key})${project.repo ? `, repo ${project.repo}` : ''}` : 'none, it is in Unsorted'}`,
      milestone && `Milestone: ${milestone.title}`, record.sourceUrl && `Source: ${record.sourceUrl}`, `Id: ${record.id}`].filter(Boolean).join('\n'),
    `Read it with the DevFlow tool get: { "type": "${type}", "id": "${key ?? record.id}" }`,
  ].join('\n\n')
}

/** Something in a connected Google service, with what an agent needs to find it again. */
export type GoogleLocatable =
  | { kind: 'file'; id: string; name: string; mime: string; url?: string | null }
  | { kind: 'event'; id: string; calendarId: string; calendar?: string; title: string; start: string; end: string; url?: string | null }
  | { kind: 'mail'; threadId: string; messageId: string; subject: string; people: string[]; url?: string | null }

const SHEETS = ['application/vnd.google-apps.spreadsheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
/** Where something in Google is, said so that an agent can read it with DevFlow's own Google tools. */
export function googleLocationPrompt(item: GoogleLocatable): string {
  const lines = (...l: (string | false | null | undefined)[]) => l.filter(Boolean).join('\n')
  if (item.kind === 'file') {
    const folder = item.mime === 'application/vnd.google-apps.folder'
    return [
      `This is about a ${folder ? 'folder' : 'file'} in Google Drive:`,
      lines(`Name: “${item.name}”`, `Type: ${item.mime}`, item.url && `Link: ${item.url}`, `File id: ${item.id}`),
      folder ? `List what is in it with the DevFlow tool drive_files: { "folderId": "${item.id}" }`
        : SHEETS.includes(item.mime) ? `Read it with the DevFlow tool sheets_read: { "spreadsheetId": "${item.id}" } (or drive_read: { "fileId": "${item.id}" })`
          : `Read it with the DevFlow tool drive_read: { "fileId": "${item.id}" }`,
    ].join('\n\n')
  }
  if (item.kind === 'event') return [
    'This is about an event in Google Calendar:',
    lines(`Event: “${item.title}”`, `When: ${item.start} to ${item.end}`, `Calendar: ${item.calendar ? `${item.calendar} (${item.calendarId})` : item.calendarId}`, item.url && `Link: ${item.url}`, `Event id: ${item.id}`),
    `Find it with the DevFlow tool calendar_events: ${JSON.stringify({ calendarId: item.calendarId, from: item.start, to: item.end, text: item.title })}`,
  ].join('\n\n')
  return [
    'This is about an email in Gmail:',
    lines(`Subject: “${item.subject}”`, item.people.length > 0 && `People: ${item.people.join(', ')}`, item.url && `Link: ${item.url}`, `Thread id: ${item.threadId}`, `Message id: ${item.messageId}`),
    `Read it with the DevFlow tool gmail_read: { "id": "${item.messageId}" }`,
  ].join('\n\n')
}
