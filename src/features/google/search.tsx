import React, { useEffect, useState } from 'react'
import { CalendarDays, FileText, Mail } from 'lucide-react'
import { driveBrowse, events, mailThreads } from '../../core/google/api'
import type { GoogleAccount } from '../../core/google/auth'
import { navigate, setParams } from '../../app/router'
import { day } from '../../app/format'
import { isoDay } from './calendar-time'

export interface Found { id: string; label: string; hint?: string; icon: React.ReactNode; group: string; open: () => void }

/** The connected Google services, searched once the text has settled. A newer search drops the answer of an older one. */
export function useGoogleSearch(google: GoogleAccount | null | undefined, text: string): { found: Found[]; searching: boolean } {
  const [state, setState] = useState<{ text: string; found: Found[]; searching: boolean }>({ text: '', found: [], searching: false })
  const term = text.trim()
  const services = google?.services ?? []
  useEffect(() => {
    if (term.length < 3 || !services.length) { setState({ text: term, found: [], searching: false }); return }
    let live = true
    setState(s => ({ text: term, found: s.text && term.startsWith(s.text) ? s.found : [], searching: true }))
    const t = setTimeout(async () => {
      const now = Date.now()
      const jobs: Promise<Found[]>[] = []
      if (services.includes('gmail')) jobs.push(mailThreads({ text: term, limit: 5 }).then(r => r.threads.map(m => ({ id: `g-mail-${m.id}`, label: m.subject || '(no subject)', hint: m.people.join(', '), icon: <Mail size={14} />, group: 'Mail', open: () => navigate(`google/gmail/all/${m.id}`) }))))
      const files = services.includes('drive') ? 'drive' : services.includes('docs') ? 'docs' : null
      if (files) jobs.push(driveBrowse(files, { text: term, limit: 5 }).then(r => r.files.map(f => ({ id: `g-file-${f.id}`, label: f.name, hint: 'Drive', icon: <FileText size={14} />, group: 'Files', open: () => navigate(f.mimeType === 'application/vnd.google-apps.folder' ? `google/drive/${f.id}` : `google/${files}/file/${f.id}`) }))))
      if (services.includes('calendar')) jobs.push(events('primary', { from: new Date(now - 90 * 86_400_000).toISOString(), to: new Date(now + 365 * 86_400_000).toISOString(), text: term, limit: 5 })
        .then(list => list.filter(e => e.status !== 'cancelled').map(e => ({ id: `g-event-${e.id}`, label: e.summary || '(no title)', hint: day(e.start.date ?? isoDay(new Date(e.start.dateTime!))), icon: <CalendarDays size={14} />, group: 'Events', open: () => setParams({ event: e.id, cal: 'primary' }) }))))
      const got = await Promise.allSettled(jobs)
      if (live) setState({ text: term, found: got.flatMap(r => (r.status === 'fulfilled' ? r.value : [])), searching: false })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [term, services.join()])
  return { found: state.text === term ? state.found : [], searching: state.searching }
}
