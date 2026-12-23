import React from 'react'
import { Download } from 'lucide-react'
import { db } from '../database/db'
import { KINDS, LOOSE, type Kind } from '../core/export/records'
import { MOST_MAIL } from '../core/export/google'
import { needsMoreAccess, seesWholeDrive, type GoogleAccount } from '../core/google/auth'
import { SERVICE_IDS, type GoogleService } from '../core/google/config'
import { downloadGoogle, downloadProjects } from './downloads'
import { openForm } from './FormDialog'
import { todayIso } from './format'
import { DRIVE_FAMILIES, EVENT_FORMATS, MAIL_FORMATS, PEOPLE_FORMATS } from './formats'
import { projectOptions } from './options'
import type { TableFormat } from '../core/export/table'
import type { GoogleFormats } from '../core/export/google'
import type { MenuItem } from '../ui'

/** The formats of a menu, for a field. */
const choices = (list: MenuItem<string>[]) => list.map(f => ({ value: f.value, label: String(f.label), icon: f.icon, description: f.hint ? String(f.hint) : undefined }))
const TEXTS = [{ value: 'md', label: 'Markdown', description: '.md' }, { value: 'docx', label: 'Word', description: '.docx' }, { value: 'html', label: 'Web pages', description: '.html' }, { value: 'txt', label: 'Plain text', description: '.txt' }]
const TABLES = [{ value: 'csv', label: 'CSV', description: '.csv' }, { value: 'xlsx', label: 'Excel', description: '.xlsx' }, { value: 'json', label: 'JSON', description: '.json' }]

const LABEL: Record<Kind, { label: string; description: string }> = {
  tasks: { label: 'Tasks', description: 'A file each, and a table for a spreadsheet' },
  notes: { label: 'Notes', description: 'With handoffs, in their folders' },
  docs: { label: 'Docs and files', description: 'With attachments, as they were added' },
  snippets: { label: 'Snippets', description: 'As code files' },
  journal: { label: 'Journal', description: 'Belongs to no project' },
}

/** Several projects at once: which, and what of them. Everything is chosen to begin with, but the journal, which is private. */
export async function openDownload() {
  const projects = (await db.projects.toArray()).filter(p => !p.deletedAt).sort((a, b) => a.order - b.order)
  const options = [...projectOptions(projects), { value: LOOSE, label: 'No project', description: 'What isn’t in a project' }]
  openForm({
    title: 'Download files', icon: <Download size={16} />, submitLabel: 'Download',
    description: 'One .zip with a folder for each project: texts in the format you choose, attached files as they are.',
    fields: [
      { key: 'projects', label: 'From', type: 'multiselect', required: true, options, initial: options.map(o => o.value).join(',') },
      { key: 'kinds', label: 'What', type: 'multiselect', required: true, options: KINDS.map(value => ({ value, ...LABEL[value] })), initial: KINDS.filter(k => k !== 'journal').join(',') },
      { key: 'as', label: 'Texts as', type: 'select', required: true, half: true, options: TEXTS, initial: 'md', when: v => /tasks|notes|docs|journal/.test(v.kinds) },
      { key: 'table', label: 'Table of tasks as', type: 'select', required: true, half: true, options: TABLES, initial: 'csv', when: v => v.kinds.includes('tasks') },
    ],
    // The window closes at once: the corner shows how far it is.
    onSubmit: v => {
      const ids = v.projects.split(','), only = ids.length === 1 && projects.find(p => p.id === ids[0])
      void downloadProjects(only ? only.name : `DevFlow ${todayIso()}`, ids, v.kinds.split(',') as Kind[], v.as, v.table as TableFormat)
    },
  })
}

const GOOGLE: Record<GoogleService, { label: string; description: string }> = {
  gmail: { label: 'Gmail', description: `The newest ${MOST_MAIL} conversations, with their attachments as mail files` },
  calendar: { label: 'Calendar', description: 'Every event, a file for each calendar' },
  drive: { label: 'Drive', description: 'My Drive with its folders' },
  docs: { label: 'Docs, Sheets and Slides', description: 'Also those shared with you' },
  photos: { label: 'Photos', description: 'The ones you brought into DevFlow' },
  contacts: { label: 'Contacts', description: 'And the people you have written to' },
  forms: { label: 'Forms', description: 'The answers people gave, as tables' },
}
/** Whole Google services at once. */
export function openGoogleDownload(google: GoogleAccount) {
  const on = SERVICE_IDS.filter(s => google.services.includes(s) && !needsMoreAccess(google, s))
  openForm({
    title: 'Download from Google', icon: <Download size={16} />, submitLabel: 'Download',
    description: `One .zip with a folder for each service, up to 1 GB.${on.some(s => s === 'drive' || s === 'docs' || s === 'forms') && !seesWholeDrive(google) ? ' From Drive, only the files DevFlow can see.' : ''}`,
    fields: [
      { key: 'services', label: 'What', type: 'multiselect', required: true, options: on.map(value => ({ value, ...GOOGLE[value] })), initial: on.join(',') },
      { key: 'files', label: 'Docs, Sheets and Slides as', type: 'select', required: true, half: true, options: choices(DRIVE_FAMILIES), initial: 'office', when: v => /drive|docs/.test(v.services) },
      { key: 'mail', label: 'Mail as', type: 'select', required: true, half: true, options: choices(MAIL_FORMATS()), initial: 'eml', when: v => v.services.includes('gmail') },
      { key: 'events', label: 'Calendars as', type: 'select', required: true, half: true, options: choices(EVENT_FORMATS), initial: 'ics', when: v => v.services.includes('calendar') },
      { key: 'people', label: 'Contacts as', type: 'select', required: true, half: true, options: [{ value: 'both', label: 'Contact cards and CSV' }, ...choices(PEOPLE_FORMATS)], initial: 'both', when: v => v.services.includes('contacts') },
    ],
    onSubmit: v => { void downloadGoogle(v.services.split(',') as GoogleService[], { files: v.files, mail: v.mail, events: v.events, people: v.people === 'both' ? undefined : v.people } as GoogleFormats) },
  })
}
