import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV } from '@devflow/core/database/db'
import { STATUS_KEY, canSyncDeadlines, deadlinesOn, setDeadlinesOn, syncDeadlinesNow, type DeadlineStatus } from '@devflow/core/google/deadlines'
import { googleIds } from '@devflow/core/google/ids'
import { connectServices, touch, useGoogle } from '../google/google'
import { useUi } from '../data/state'
import { Checkbox, Switch } from '@devflow/ui'

/* Due dates in the DevFlow calendar in Google. */

/** The id of DevFlow's calendar in Google, once it was made. */
export const useDeadlineCalendarId = () => {
  const google = useGoogle()
  return useLiveQuery(async () => (await googleIds()).calendar ?? null, [google?.email])
}

/** "Also in Google Calendar": due dates in a calendar of DevFlow's own. Asks Google once for that permission. */
/** Whether due dates and the roadmap go to the DevFlow calendar in Google, and how to turn that on and off. */
export function useDeadlines() {
  const google = useGoogle()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const status = useLiveQuery(async () => (await db.kv.get(STATUS_KEY))?.value as DeadlineStatus | undefined, [])
  useEffect(() => { void deadlinesOn().then(setOn) }, [google?.scopes?.join()])
  const toggle = async (next: boolean) => {
    setBusy(true)
    try {
      if (next && !(await canSyncDeadlines()) && !(await connectServices(['calendar'], { deadlines: true }))) return
      const r = await setDeadlinesOn(next)
      setOn(next)
      touch('calendar')
      const status = await getKV<DeadlineStatus | null>(STATUS_KEY, null)
      if (next && (!r?.ok || !status?.ok)) useUi.getState().toast({ text: `Dates couldn’t go to Google Calendar: ${r?.error ?? status?.error ?? 'unknown problem'}`, tone: 'error' })
      else useUi.getState().toast({ text: next ? 'Dates are now in Google Calendar' : 'Sync is off. The DevFlow calendar stays in Google.' })
    } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } finally { setBusy(false) }
  }
  const again = async () => { setBusy(true); const r = await syncDeadlinesNow(); touch('calendar'); setBusy(false); if (!r.ok) useUi.getState().toast({ text: r.error ?? 'It didn’t work', tone: 'error' }) }
  return { connected: !!google?.services.includes('calendar'), on, busy, status, toggle, again }
}

/** Due dates in Google Calendar: a tick box (the Calendar page) or a switch with its state under the row (Settings). */
export function DeadlineSwitch({ label = 'Also in Google Calendar', part }: { label?: string; part?: 'switch' | 'status' }) {
  const { connected, on, busy, status, toggle, again } = useDeadlines()
  if (!connected || on === null) return null
  const line = on && status && <p className="g-deadline-status" data-error={!status.ok || undefined}>
    {status.ok ? `${status.count ?? 0} ${status.count === 1 ? 'date' : 'dates'} in Google, synced ${ago(status.at)}.` : status.error}
    <button type="button" className="link-btn" disabled={busy} onClick={() => void again()}>{busy ? 'Syncing…' : status.ok ? 'Sync now' : 'Try again'}</button></p>
  if (part === 'switch') return <Switch checked={on} disabled={busy} onChange={v => void toggle(v)} label={label} />
  if (part === 'status') return line || null
  return (
    <div className="g-deadline-switch">
      <Checkbox checked={on} disabled={busy} onChange={v => void toggle(v)} label={label} />
      {line}
    </div>
  )
}
const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString() }

/** Tasks worth planning time for: the ones being worked on, then what is ready, soonest due first. */
