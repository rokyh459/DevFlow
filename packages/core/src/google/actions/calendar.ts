import { z } from 'zod'
import { db } from '../../database/db'
import { ActionError, execute } from '../../actions/registry'
import * as api from '../api'
import { BLOCK_MINUTES, EVENT_TASK } from '../links'
import { isClosed, isLive, taskKey } from '../../model/plan'
import { when, define, show, at, text, instead } from './define'

const eventFields = {
  title: z.string().trim().min(1), start: when, end: when,
  description: z.string().optional(), location: z.string().optional(), timeZone: z.string().optional().describe('IANA name, e.g. Asia/Dhaka'),
  attendees: z.array(z.string().email()).default([]).describe('Guests; Google emails each one an invitation'),
  meet: z.boolean().default(false).describe('Add a Google Meet link'),
}
define({
  name: 'calendar.event.create', service: 'calendar', title: 'Add a calendar event',
  description: 'Add an event to a calendar (calendarId "primary" for the main one). Guests get an email invitation, so adding any always asks.',
  input: z.object({ calendarId: z.string().default('primary'), ...eventFields, projectId: z.string().optional().describe('A DevFlow project this meeting is about: it shows on the project') }).strict(),
  always: i => i.attendees.length > 0,
  preview: async i => ({
    title: `Add “${i.title}” to ${i.calendarId === 'primary' ? 'your calendar' : i.calendarId}`,
    details: [{ label: 'When', text: show({ start: at(i.start), end: at(i.end) }) }, ...text('Project', i.projectId && (await projectNamed(i.projectId))), ...text('Where', i.location), ...(i.meet ? text('Video call', 'A new Google Meet link') : []), ...text('Guests (they get an email)', i.attendees.join(', ')), ...text('Details', i.description)],
  }),
  async run(i) {
    if (i.projectId) await projectNamed(i.projectId)
    const e = await api.eventCreate(i.calendarId, { summary: i.title, description: i.description, location: i.location, start: at(i.start, i.timeZone), end: at(i.end, i.timeZone), ...(i.attendees.length ? { attendees: i.attendees.map(email => ({ email })) } : {}), ...(i.meet ? api.newMeet() : {}) })
    if (i.projectId) await execute('project.google.link', { id: i.projectId, ref: { kind: 'event', id: e.id, calendarId: i.calendarId, title: i.title } }, { via: 'system', actor: 'Google Calendar' })
    return { result: { eventId: e.id, url: e.htmlLink, ...(e.hangoutLink ? { meet: e.hangoutLink } : {}) }, summary: `Added “${i.title}” to Google Calendar` }
  },
})
define({
  name: 'calendar.event.update', service: 'calendar', title: 'Change a calendar event',
  description: 'Change an event: pass only what changes. Adding guests always asks (they get an email).',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string(), title: z.string().trim().min(1).optional(), start: when.optional(), end: when.optional(), description: z.string().optional(), location: z.string().optional(), timeZone: z.string().optional(), attendees: z.array(z.string().email()).optional().describe('All guests after the change, not only new ones'), meet: z.boolean().optional().describe('true adds a Google Meet link, false takes it away'), notifyGuests: z.boolean().default(false).describe('Email the guests about the change') }).strict(),
  always: i => !!i.attendees || i.notifyGuests,
  async preview(i) {
    const e = await api.eventGet(i.calendarId, i.eventId)
    const next = { start: i.start ? at(i.start) : e.start, end: i.end ? at(i.end) : e.end }
    return {
      title: `Change “${e.summary ?? 'an event'}”`,
      details: [
        ...(i.title ? [{ label: 'New title', text: i.title }] : []),
        ...(i.start || i.end ? [{ label: 'When', text: `${show(e)} → ${show(next)}` }] : []),
        ...text('Where', i.location), ...(i.meet === undefined ? [] : text('Video call', i.meet ? e.hangoutLink ? 'Keeps its Google Meet link' : 'A new Google Meet link' : 'Takes its video link away')), ...text('Details', i.description), ...(i.attendees ? [{ label: 'Guests (they get an email)', text: i.attendees.join(', ') || '(nobody)' }] : []),
        ...(i.notifyGuests && !i.attendees ? text('Guests who get an email', e.attendees?.map(a => a.email).join(', ')) : []),
      ],
    }
  },
  async run(i) {
    // Guests who stay keep their answer.
    const was = i.attendees || i.meet ? await api.eventGet(i.calendarId, i.eventId) : null, now = was?.attendees ?? []
    const e = await api.eventUpdate(i.calendarId, i.eventId, {
      ...(i.title ? { summary: i.title } : {}), ...(i.description !== undefined ? { description: i.description } : {}), ...(i.location !== undefined ? { location: i.location } : {}),
      ...(i.start ? { start: instead(at(i.start, i.timeZone)) } : {}), ...(i.end ? { end: instead(at(i.end, i.timeZone)) } : {}), ...(i.attendees ? { attendees: i.attendees.map(email => now.find(a => a.email.toLowerCase() === email.toLowerCase()) ?? { email }) } : {}),
      // A link people already have stays the same one.
      ...(i.meet === false ? { conferenceData: null } : i.meet && !was?.hangoutLink ? api.newMeet() : {}),
    }, i.notifyGuests || !!i.attendees)
    return { result: { eventId: e.id, url: e.htmlLink, ...(e.hangoutLink ? { meet: e.hangoutLink } : {}) }, summary: `Changed “${e.summary}” in Google Calendar` }
  },
})
define({
  name: 'calendar.event.delete', service: 'calendar', title: 'Delete a calendar event',
  description: 'Delete an event; its guests are told. Always asks.',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const e = await api.eventGet(i.calendarId, i.eventId); return { title: `Delete “${e.summary ?? 'an event'}”`, details: [{ label: 'When', text: show(e) }, ...text('Guests (they get an email)', e.attendees?.map(a => a.email).join(', '))] } },
  async run(i) { await api.eventDelete(i.calendarId, i.eventId); return { result: { deleted: i.eventId }, summary: 'Deleted an event from Google Calendar' } },
})

export const projectNamed = async (id: string) => {
  const p = await db.projects.get(id)
  if (!p || !isLive(p)) throw new ActionError(`There is no project ${id}.`, 'not_found')
  return p.name
}
define({
  name: 'calendar.block', service: 'calendar', title: 'Plan time for a task',
  description: 'Hold time in the main calendar to work on a task. Without end, it lasts as long as the task’s size suggests (an hour when it has none). The event is marked with the task, so the task shows it.',
  input: z.object({ taskId: z.string(), start: z.string().describe('ISO date-time with offset'), end: z.string().optional(), timeZone: z.string().optional() }).strict(),
  async preview(i) { const { task, label, end } = await blockOf(i); return { title: `Hold time for ${label}`, details: [{ label: 'When', text: show({ start: at(i.start), end: at(end) }) }, ...text('Task', task.title)] } },
  async run(i) {
    const { task, label, end, project } = await blockOf(i)
    const e = await api.eventCreate('primary', {
      summary: label, start: at(i.start, i.timeZone), end: at(end, i.timeZone), transparency: 'opaque',
      description: `Time for a task in DevFlow${project ? `, ${project.name}` : ''}.${task.description ? `

${task.description.slice(0, 600)}` : ''}`,
      extendedProperties: { private: { [EVENT_TASK]: task.id } },
    } as Partial<api.CalEvent>)
    return { result: { eventId: e.id, calendarId: 'primary', url: e.htmlLink }, summary: `Held time for ${label}` }
  },
})
async function blockOf(i: { taskId: string; start: string; end?: string }) {
  const task = await db.tasks.get(i.taskId)
  if (!task || !isLive(task)) throw new ActionError(`There is no task ${i.taskId}.`, 'not_found')
  if (isClosed(task)) throw new ActionError('That task is finished already.')
  const project = task.projectId ? await db.projects.get(task.projectId) : undefined
  const start = Date.parse(i.start)
  if (Number.isNaN(start) || !/T/.test(i.start)) throw new ActionError('start has to be a date and time, like 2026-12-20T15:00:00+06:00.')
  const end = i.end ?? new Date(start + (BLOCK_MINUTES[task.size ?? ''] ?? 60) * 60_000).toISOString()
  if (Date.parse(end) <= start) throw new ActionError('The end has to be after the start.')
  const key = project ? taskKey(task, project) : null
  return { task, project, end, label: `${key ? `${key} ` : ''}${task.title}` }
}

const ANSWER = { accepted: 'Yes', tentative: 'Maybe', declined: 'No' } as const
define({
  name: 'calendar.event.respond', service: 'calendar', title: 'Answer an invitation',
  description: 'Say yes, maybe or no to an event the person is invited to. The organiser is told, so it always asks.',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string(), response: z.enum(['accepted', 'tentative', 'declined']) }).strict(),
  always: () => true,
  async preview(i) { const e = await api.eventGet(i.calendarId, i.eventId); return { title: `Answer “${ANSWER[i.response]}” to “${e.summary ?? 'an event'}”`, details: [{ label: 'When', text: show(e) }, ...text('Organiser', e.organizer?.email)] } },
  async run(i) {
    const e = await api.eventGet(i.calendarId, i.eventId)
    if (!e.attendees?.some(a => a.self)) throw new ActionError('You aren’t a guest of this event.')
    await api.eventUpdate(i.calendarId, i.eventId, { attendees: e.attendees.map(a => (a.self ? { ...a, responseStatus: i.response } : a)) }, true)
    return { result: { eventId: i.eventId, response: i.response }, summary: `Answered “${ANSWER[i.response]}” to “${e.summary ?? 'an event'}”` }
  },
})
