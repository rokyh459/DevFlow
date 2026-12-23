import React, { useEffect, useState } from 'react'
import { CalendarCheck, CalendarDays, ClipboardList, Contact, Copy, Download, FileSpreadsheet, FolderSearch, HardDrive, Image, Link2, LogOut, Mail, MoreHorizontal, Paperclip, Plug, Power } from 'lucide-react'
import { DeadlineSwitch } from '../google/links-ui'
import { agentAccess, disconnectGoogle, getClientId, leaveWholeDrive, needsMoreAccess, redirectUrl, seesWholeDrive, setAgentAccess, setClientId } from '../../core/google/auth'
import { GOOGLE_CLIENT_ID, SERVICES, SERVICE_IDS, type AgentAccess, type GoogleService } from '../../core/google/config'
import { setFileStore } from '../../core/google/files'
import { connectServices, forgetGoogle, touch, useGoogle, useFileStore } from '../../app/google'
import { openGoogleDownload } from '../../app/DownloadForm'
import type { GoogleFormats } from '../../core/export/google'
import { downloadGoogle } from '../../app/downloads'
import { DRIVE_FAMILIES, EVENT_FORMATS, MAIL_FORMATS, PEOPLE_FORMATS, downloadItem, pickedFormat } from '../../app/formats'
import { useSharedWith } from '../../app/format'
import { GOOGLE } from '../../app/nav'
import { href } from '../../app/router'
import { confirmAction } from '../../app/FormDialog'
import { Avatar, Button, ButtonLink, IconButton, Menu, Segmented, Select, type MenuEntry } from '../../ui'
import { SetGroup, SetNote, SetRow } from './parts'

const ICONS: Record<GoogleService, React.ComponentType<{ size?: number }>> = { drive: HardDrive, docs: FileSpreadsheet, calendar: CalendarDays, gmail: Mail, photos: Image, contacts: Contact, forms: ClipboardList }
/** What a whole service can be downloaded as. */
const OF: Partial<Record<GoogleService, { as: keyof GoogleFormats; formats: MenuEntry<string>[] }>> = { drive: { as: 'files', formats: DRIVE_FAMILIES }, docs: { as: 'files', formats: DRIVE_FAMILIES }, gmail: { as: 'mail', formats: MAIL_FORMATS() }, calendar: { as: 'events', formats: EVENT_FORMATS }, contacts: { as: 'people', formats: PEOPLE_FORMATS } }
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
  const shared = useSharedWith()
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
  const allRow = rest.length > 1 && (
    <SetRow icon={<Plug size={16} />} title={google ? 'Connect the rest' : 'Connect everything'} hint={`One Google sign-in for ${google ? `the ${rest.length} services that are off` : 'every service below'}. You can leave any of them out there.`}>
      <Button size="s" variant="primary" icon={<Plug size={13} />} loading={busy === 'all'} disabled={!clientId || !!busy} onClick={() => connect(rest)}>Connect all</Button>
    </SetRow>
  )
  return (
    <>
      {!clientId && <ClientSetup onSaved={setId} />}
      <SetGroup label="Google services">
        {google && (
          <SetRow icon={<Avatar login={null} name={google.name ?? google.email} url={google.picture} />} title={google.name ?? google.email} hint={google.email}>
            <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Disconnect Google?', `Every Google service is turned off on this computer${shared ? `, in ${shared} too,` : ''} and DevFlow gives its access back to Google. Files kept in Drive stay there; open them again after reconnecting.`, 'Disconnect', () => disconnectGoogle())}>Disconnect</Button>
          </SetRow>
        )}
        {!!google?.services.length && (
          <SetRow icon={<Download size={16} />} title="Download from Google" hint="Mail, calendars, files, photos, contacts and form answers in one .zip. You choose which."><Button size="s" onClick={() => openGoogleDownload(google)}>Download…</Button></SetRow>
        )}
        {allRow}
        {SERVICE_IDS.map(s => {
          const Icon = ICONS[s]
          const on = !!google?.services.includes(s)
          const access = on ? agentAccess(google, s) : 'off'
          return (
            <SetRow key={s} icon={<Icon size={16} />} on={on} title={<>{SERVICES[s].label}{on && <span className="set-on">On</span>}</>} hint={SERVICES[s].about}
              below={on && s !== 'photos' && (
                <div className="set-agents">
                  <span>Agents</span>
                  <Select size="s" searchable={false} label={`What agents may do with ${SERVICES[s].label}`} value={access} options={SERVICES[s].readOnly ? ACCESS.filter(a => a.value !== 'ask') : ACCESS} onChange={v => v && setAgentAccess(s, v as AgentAccess)} />
                  <span className="set-agents-what">{access === 'off' ? 'Nothing.' : access === 'read' ? `They can ${SERVICES[s].agents.read}.` : `They can ${SERVICES[s].agents.read}; ${SERVICES[s].agents.write} after you allow it.`}</span>
                </div>
              )}>
              {on
                ? <>
                  {needsMoreAccess(google, s) ? <Button size="s" variant="primary" loading={busy === s} disabled={!!busy} onClick={() => connect([s])}>Allow more</Button> : GOOGLE.some(g => g.path === `google/${s}`) && <ButtonLink size="s" href={href(`google/${s}`)}>Open</ButtonLink>}
                  <Menu label={`More for ${SERVICES[s].label}`} placement="bottom-end" onPick={v => (pickedFormat(v) !== null ? void downloadGoogle([s], pickedFormat(v) ? { [OF[s]!.as]: pickedFormat(v) } : undefined) : disconnectGoogle(s))} items={[...(needsMoreAccess(google, s) ? [] : [downloadItem(OF[s]?.formats ?? [], 'Download all of it')]), { value: 'off', label: `Turn off ${SERVICES[s].label}`, icon: <Power size={14} /> }]}
                    trigger={p => <IconButton small label={`More for ${SERVICES[s].label}`} {...p}><MoreHorizontal size={16} /></IconButton>} />
                </>
                : <Button size="s" icon={<Plug size={13} />} loading={busy === s} disabled={!clientId || !!busy} onClick={() => connect([s])}>Connect</Button>}
            </SetRow>
          )
        })}
      </SetGroup>
      <SetGroup title="Options">
        {google?.services.some(s => s === 'drive' || s === 'docs') && (
          <SetRow icon={<FolderSearch size={16} />} title="Files DevFlow can see in your Drive" hint={seesWholeDrive(google) ? 'All of it. Agents can read it too, as far as you let them into Drive and Docs above.' : 'Only the files it made. Choose Whole Drive to browse and edit everything there.'}>
            <Segmented size="s" label="Files DevFlow can see in your Drive" value={seesWholeDrive(google) ? 'all' : 'own'} options={[{ value: 'own', label: 'Its own' }, { value: 'all', label: 'Whole Drive' }]}
              onChange={v => { if (v === 'all') void connectServices([google.services.includes('drive') ? 'drive' : 'docs'], { wholeDrive: true }); else void leaveWholeDrive().then(() => { forgetGoogle(); touch('files') }) }} />
          </SetRow>
        )}
        {google?.services.includes('calendar') && (
          <SetRow icon={<CalendarCheck size={16} />} title="Due dates and roadmap in Google Calendar" hint="Task due dates and milestones go to a calendar called “DevFlow”. Move one there and it moves here too."
            below={<DeadlineSwitch part="status" />}><DeadlineSwitch part="switch" label="Due dates and roadmap in Google Calendar" /></SetRow>
        )}
        <SetRow icon={<Paperclip size={16} />} title="Keep attached files in" hint={`${store === 'drive' ? 'New files go to DevFlow/<project> in your Drive; the backup only lists them.' : 'New files go into your private GitHub backup.'} You can choose for each upload, and move a file later.`}>
          {google?.services.includes('drive')
            ? <Segmented size="s" label="Keep attached files in" value={store} onChange={v => setFileStore(v as 'github' | 'drive')} options={[{ value: 'github', label: 'GitHub' }, { value: 'drive', label: 'Drive' }]} />
            : <span className="set-hint">Connect Drive to choose</span>}
        </SetRow>
      </SetGroup>
      {clientId && clientId !== GOOGLE_CLIENT_ID && <SetNote>Using your own Google client. <button type="button" className="link-btn" onClick={async () => { await setClientId(null); setId(await getClientId()) }}>Use DevFlow’s</button></SetNote>}
    </>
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
