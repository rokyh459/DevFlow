import React, { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { RefreshCw } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { agentAccess, needsMoreAccess, type GoogleAccount } from '@devflow/core/google/auth'
import { SERVICES, type GoogleService } from '@devflow/core/google/config'
import { Page } from '@devflow/kit/layout/Page'
import { areaOf, forgetGoogle, touch, useGoogle } from '@devflow/kit/google/google'
import { GOOGLE } from '@devflow/kit/routing/nav'
import { href, navigate, useRoute } from '@devflow/kit/routing/router'
import { EmptyState, IconButton, type ArtName } from '@devflow/ui'
import { CalendarPage } from './Calendar'
import { Files } from './Files'
import { MailPage } from './Mail'
import { PhotosPage } from './Photos'
import '@devflow/kit/google/google.css'
import { Connect } from '@devflow/kit/google/connect'

/** Contacts and Forms have no page: they work inside mail and events, and for agents. */
type WithPage = Exclude<GoogleService, 'contacts' | 'forms'>
const ART: Record<WithPage, ArtName> = { drive: 'docs', docs: 'docs', calendar: 'timeline', gmail: 'notes', photos: 'docs' }

/** #/google/<service>: one page for each connected Google service, showing what Google has in DevFlow's own look. */
export function Google() {
  const route = useRoute()
  const google = useGoogle()
  const service = route.path[1] as WithPage | undefined
  const known = service && service in ART
  useEffect(() => {
    if (google === undefined || known) return
    const first = GOOGLE.find(g => google?.services.includes(g.path.split('/')[1] as GoogleService))
    navigate(first?.path ?? 'settings/connections')
  }, [google, known])
  useFollowAgents()
  // Nothing of one account may be shown under another.
  const email = useRef(google?.email)
  if (google !== undefined && email.current !== google?.email) { if (email.current) forgetGoogle(); email.current = google?.email }
  if (google === undefined || !known) return null

  const nav = GOOGLE.find(n => n.path === `google/${service}`)!
  if (!google?.services.includes(service)) {
    return <Page title={nav.label} icon={nav.icon}><EmptyState art={ART[service]} title={`${SERVICES[service].label} isn’t connected`} actions={<Connect services={[service]}>Connect {SERVICES[service].label}</Connect>}>{SERVICES[service].about}</EmptyState></Page>
  }
  if (needsMoreAccess(google, service)) {
    return <Page title={nav.label} icon={nav.icon}><EmptyState art={ART[service]} title={`${SERVICES[service].label} needs one more yes`} actions={<Connect services={[service]}>Ask Google</Connect>}>DevFlow needs one more permission from Google.</EmptyState></Page>
  }
  if (service === 'calendar') return <CalendarPage google={google} />
  if (service === 'gmail') return <MailPage google={google} />
  if (service === 'photos') return <PhotosPage />
  return <Files key={service} service={service} google={google} />
}

/** An agent's change, once allowed, runs in the background: read again what it touched. And after being away for a while. */
function useFollowAgents() {
  const last = useLiveQuery(async () => (await db.activity.orderBy('at').reverse().limit(20).toArray()).find(a => a.via === 'agent' && a.action.startsWith('google:')) ?? null, [])
  const seen = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (last === undefined) return
    if (seen.current !== undefined && last && last.id !== seen.current) touch(areaOf(last.action.slice('google:'.length)))
    seen.current = last?.id ?? null
  }, [last])
  useEffect(() => {
    let left = Date.now()
    const on = () => {
      if (document.hidden) left = Date.now()
      else if (Date.now() - left > 60_000) touch('all')
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
}

const ACCESS = { ask: 'Agents ask before changes', read: 'Agents can only read', off: 'Agents have no access' }
/** What agents may do here, linking to where it is set. */
export const AgentNote = ({ google, service }: { google: GoogleAccount; service: GoogleService }) =>
  <a className="g-agents hide-narrow" href={href('settings/connections')}>{ACCESS[agentAccess(google, service)]}</a>

export const Reload = ({ loading, onClick, keys }: { loading: boolean; onClick: () => void; /** Its shortcut. */ keys?: string }) =>
  <IconButton small label="Get the latest from Google" shortcut={keys} onClick={onClick}><RefreshCw size={15} className={loading ? 'spin' : undefined} /></IconButton>

