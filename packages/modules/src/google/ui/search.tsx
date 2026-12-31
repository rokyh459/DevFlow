import React from 'react'
import { CalendarDays, FileText, Mail, UserRound } from 'lucide-react'
import { calendars, contactsSearch, driveBrowse, events, mailThreads, type Cal } from '@devflow/core/google/api'
import type { GoogleAccount } from '@devflow/core/google/auth'
import { navigate, setParams } from '@devflow/kit/routing/router'
import { day } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import type { Source } from '@devflow/kit/registry/search'
import { compose } from './Compose'
import { isoDay } from '@devflow/kit/calendar/time'

const DAY = 86_400_000
let known: { email: string; at: number; list: Promise<Cal[]> } | null = null
/** The calendars that are shown, asked for once in a while and not with every word. */
function shownCalendars(email: string) {
  if (known?.email !== email || Date.now() - known.at > 5 * 60_000) {
    const list = calendars().then(all => all.filter(c => c.primary || c.selected).slice(0, 10))
    known = { email, at: Date.now(), list }
    list.catch(() => { known = null })
  }
  return known!.list
}

/** The connected Google services, to search. */
export function googleSources(google: GoogleAccount | null | undefined): Source[] {
  const has = new Set<string>(google?.services ?? []), out: Source[] = []
  if (has.has('gmail')) out.push({ name: 'Gmail', find: term => mailThreads({ text: term, limit: 8 }).then(r => r.threads.map(m => (
    { id: `g-mail-${m.id}`, label: m.subject || '(no subject)', hint: m.people.join(', '), body: m.snippet, icon: <Mail size={15} />, group: 'Mail', open: () => navigate(`google/gmail/all/${m.id}`) }))) })
  const files = has.has('drive') ? 'drive' : has.has('docs') ? 'docs' : null
  if (files) out.push({ name: 'Drive', find: term => driveBrowse(files, { text: term, limit: 8 }).then(r => r.files.map(f => (
    { id: `g-file-${f.id}`, label: f.name, hint: 'Drive', icon: <FileText size={15} />, group: 'Files', open: () => navigate(f.mimeType === 'application/vnd.google-apps.folder' ? `google/drive/${f.id}` : `google/${files}/file/${f.id}`) }))) })
  if (has.has('calendar')) out.push({ name: 'Calendar', find: async term => {
    const now = Date.now(), span = { from: new Date(now - 90 * DAY).toISOString(), to: new Date(now + 365 * DAY).toISOString() }
    const cals = await shownCalendars(google!.email)
    // One calendar that can't be read doesn't hide what the others have.
    const got = await Promise.allSettled(cals.map(c => events(c.primary ? 'primary' : c.id, { ...span, text: term, limit: 5 }).then(list => list.map(e => ({ e, cal: c.primary ? 'primary' : c.id })))))
    if (got.length && got.every(r => r.status === 'rejected')) throw new Error('No calendar answered')
    const at = (e: { start: { date?: string; dateTime?: string } }) => e.start.date ?? isoDay(new Date(e.start.dateTime!))
    return got.flatMap(r => (r.status === 'fulfilled' ? r.value : [])).filter(({ e }) => e.status !== 'cancelled')
      .sort((a, b) => at(a.e).localeCompare(at(b.e))).slice(0, 8)
      .map(({ e, cal }) => ({ id: `g-event-${cal}-${e.id}`, label: e.summary || '(no title)', hint: day(at(e)), icon: <CalendarDays size={15} />, group: 'Events', open: () => setParams({ event: e.id, cal }) }))
  } })
  if (has.has('contacts')) out.push({ name: 'Contacts', find: term => contactsSearch(term, 6).then(list => list.map(c => {
    const to = c.emails[0] ?? c.phones?.[0] ?? '', write = has.has('gmail') && !!c.emails[0]
    return {
      id: `g-person-${to}`, label: c.name || to, hint: write ? `Write to ${to}` : `Copy ${to}`, icon: <UserRound size={15} />, group: 'People',
      open: () => { if (write) compose({ to: c.name ? `${c.name.replace(/[<>",]/g, '')} <${to}>` : to }); else void navigator.clipboard.writeText(to).then(() => useUi.getState().toast({ text: `Copied ${to}` })) },
    }
  })) })
  return out
}
