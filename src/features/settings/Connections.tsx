import React, { useEffect, useState } from 'react'
import { CalendarDays, Copy, FileSpreadsheet, HardDrive, Image, Link2, LogOut, Mail, Plug } from 'lucide-react'
import { DeadlineSwitch } from '../google/links-ui'
import { agentAccess, disconnectGoogle, getClientId, leaveWholeDrive, needsMoreAccess, redirectUrl, seesWholeDrive, setAgentAccess, setClientId } from '../../core/google/auth'
import { GOOGLE_CLIENT_ID, SERVICES, SERVICE_IDS, type AgentAccess, type GoogleService } from '../../core/google/config'
import { setFileStore } from '../../core/google/files'
import { connectServices, forgetGoogle, touch, useGoogle, useFileStore } from '../../app/google'
import { href } from '../../app/router'
import { confirmAction } from '../../app/FormDialog'
import { Avatar, Button, ButtonLink, Segmented, Select } from '../../ui'

const ICONS: Record<GoogleService, React.ComponentType<{ size?: number }>> = { drive: HardDrive, docs: FileSpreadsheet, calendar: CalendarDays, gmail: Mail, photos: Image }
const ACCESS: { value: AgentAccess; label: string; description: string }[] = [
  { value: 'ask', label: 'Read, ask before changes', description: 'Reading just works; every change waits for you in Approvals' },
  { value: 'read', label: 'Read only', description: 'Agents can look but never change anything' },
  { value: 'off', label: 'No access', description: 'Agents can’t use it at all' },
]

/**
 * Settings → Connections: Google services, connected one by one (Google asks only for that service's
 * permission) or all in one sign-in, what agents may do with each, and where attached files are kept.
 */
export function Connections() {
  const google = useGoogle()
  const store = useFileStore()
  const [busy, setBusy] = useState<GoogleService | 'all' | null>(null)
  const [clientId, setId] = useState<string | null>(null)
  useEffect(() => { getClientId().then(setId) }, [])
  const connect = async (services: GoogleService[]) => {
    setBusy(services.length > 1 ? 'all' : services[0])
    await connectServices(services)
    setBusy(null)
  }
  if (google === undefined || clientId === null) return null
  const rest = SERVICE_IDS.filter(s => !google?.services.includes(s))
  return (
    <div className="connections">
      {!clientId && <ClientSetup onSaved={setId} />}
      {google && (
        <div className="setting-row">
          <div className="conn-account">
            <Avatar login={null} name={google.name ?? google.email} url={google.picture} size="l" />
            <div><strong>{google.name ?? google.email}</strong><p className="muted">{google.email}</p></div>
          </div>
          <div className="setting-control">
            <Button icon={<LogOut size={14} />} onClick={() => confirmAction('Disconnect Google?', 'Every Google service is turned off on this computer and DevFlow gives its access back to Google. Files kept in Drive stay there; open them again after reconnecting.', 'Disconnect', () => disconnectGoogle())}>Disconnect</Button>
          </div>
        </div>
      )}
      <ul className="conn-list">
        {rest.length > 1 && (
          <li className="conn-row conn-all">
            <div className="conn-main">
              <strong>{google ? 'Connect the rest' : 'Connect everything'}</strong>
              <p className="muted">One Google sign-in for {google ? `the ${rest.length} services that are still off` : 'every service below'}. You can untick any of them there.</p>
            </div>
            <div className="conn-action">
              <Button size="s" variant="primary" icon={<Plug size={13} />} loading={busy === 'all'} disabled={!clientId || !!busy} onClick={() => connect(rest)}>Connect all</Button>
            </div>
          </li>
        )}
        {SERVICE_IDS.map(s => {
          const Icon = ICONS[s]
          const on = !!google?.services.includes(s)
          return (
            <li key={s} className="conn-row" data-on={on || undefined}>
              <span className="conn-icon"><Icon size={16} /></span>
              <div className="conn-main">
                <strong>{SERVICES[s].label}</strong>
                <p className="muted">{SERVICES[s].about}</p>
                {on && s !== 'photos' && (
                  <div className="conn-agents">
                    <span className="faint">Agents</span>
                    <Select size="s" searchable={false} label={`What agents may do with ${SERVICES[s].label}`} value={agentAccess(google, s)} options={ACCESS} onChange={v => v && setAgentAccess(s, v as AgentAccess)} />
                    <span className="faint hide-narrow">{agentAccess(google, s) === 'off' ? 'nothing' : agentAccess(google, s) === 'read' ? SERVICES[s].agents.read : `${SERVICES[s].agents.read}; ${SERVICES[s].agents.write} after you allow it`}</span>
                  </div>
                )}
              </div>
              <div className="conn-action">
                {on
                  ? <><Button size="s" variant="ghost" onClick={() => disconnectGoogle(s)}>Turn off</Button>
                    {needsMoreAccess(google, s) ? <Button size="s" variant="primary" loading={busy === s} disabled={!!busy} onClick={() => connect([s])}>Allow more</Button> : <ButtonLink size="s" href={href(`google/${s}`)}>Open</ButtonLink>}</>
                  : <Button size="s" icon={<Plug size={13} />} loading={busy === s} disabled={!clientId || !!busy} onClick={() => connect([s])}>Connect</Button>}
              </div>
            </li>
          )
        })}
      </ul>
      {google?.services.some(s => s === 'drive' || s === 'docs') && (
        <div className="setting-row">
          <div><strong>Files DevFlow can see in your Drive</strong><p className="muted">{seesWholeDrive(google) ? 'Everything in your Drive. Agents can read it too, as far as you let them into Drive and Docs above.' : 'Only the ones it made. Let it into your whole Drive to browse and edit everything here; agents can then read it too.'}</p></div>
          <div className="setting-control">
            <Segmented size="s" label="Files DevFlow can see in your Drive" value={seesWholeDrive(google) ? 'all' : 'own'} options={[{ value: 'own', label: 'Its own' }, { value: 'all', label: 'Whole Drive' }]}
              onChange={v => { if (v === 'all') void connectServices([google.services.includes('drive') ? 'drive' : 'docs'], { wholeDrive: true }); else void leaveWholeDrive().then(() => { forgetGoogle(); touch('files') }) }} />
          </div>
        </div>
      )}
      {google?.services.includes('calendar') && (
        <div className="setting-row">
          <div><strong>Due dates in Google Calendar</strong><p className="muted">Task due dates and milestone target dates, in a calendar of DevFlow’s own called “DevFlow”. Move one there and the date changes here too. DevFlow can’t see or change your other calendars through it.</p></div>
          <div className="setting-control"><DeadlineSwitch label="Put them in" /></div>
        </div>
      )}
      <div className="setting-row">
        <div><strong>Keep attached files in</strong><p className="muted">{store === 'drive' ? 'New files go to DevFlow/<project> in your Google Drive; the backup only lists them.' : 'New files go into the private GitHub backup repo.'} You can pick for each upload, and move a file later.</p></div>
        <div className="setting-control">
          {google?.services.includes('drive')
            ? <Segmented size="s" label="Keep attached files in" value={store} onChange={v => setFileStore(v as 'github' | 'drive')} options={[{ value: 'github', label: 'GitHub backup' }, { value: 'drive', label: 'Google Drive' }]} />
            : <span className="faint">Connect Google Drive to choose</span>}
        </div>
      </div>
      {clientId && clientId !== GOOGLE_CLIENT_ID && <p className="hint-line"><span>Using your own Google client. <button type="button" className="link-btn" onClick={async () => { await setClientId(null); setId(await getClientId()) }}>Use DevFlow’s</button></span></p>}
    </div>
  )
}

/** For a build without DevFlow's Google client (a fork, or development): paste one of your own. */
function ClientSetup({ onSaved }: { onSaved: (id: string) => void }) {
  const [id, setId] = useState('')
  const url = redirectUrl()
  return (
    <div className="notice amber conn-setup">
      <Link2 size={15} />
      <div>
        <strong>This copy of DevFlow has no Google client yet.</strong> In Google Cloud, create an OAuth client of type “Web application”,
        add this as its redirect URI, and paste its client ID here.
        <div className="conn-copy">
          <code>{url || 'chrome-extension redirect URL'}</code>
          <Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={() => navigator.clipboard.writeText(url)}>Copy</Button>
        </div>
        <form className="conn-copy" onSubmit={async e => { e.preventDefault(); if (!id.trim()) return; await setClientId(id); onSaved(id.trim()) }}>
          <input className="input" value={id} onChange={e => setId(e.target.value)} placeholder="…apps.googleusercontent.com" aria-label="Google client ID" />
          <Button size="s" type="submit" variant="primary">Save</Button>
        </form>
      </div>
    </div>
  )
}
