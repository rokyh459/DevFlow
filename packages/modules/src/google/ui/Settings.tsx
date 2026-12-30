import React, { useEffect, useState } from 'react'
import { CalendarCheck, CalendarDays, ClipboardList, Contact, Copy, Download, FileSpreadsheet, FolderSearch, HardDrive, Image, Link2, LogOut, Mail, MoreHorizontal, Paperclip, Plug, Power } from 'lucide-react'
import { DeadlineSwitch } from '@devflow/kit/calendar/deadlines'
import { agentAccess, disconnectGoogle, getClientId, leaveWholeDrive, needsMoreAccess, redirectUrl, seesWholeDrive, setAgentAccess, setClientId, serviceOn } from '@devflow/core/google/auth'
import { GOOGLE_CLIENT_ID, SERVICES, SERVICE_IDS, type AgentAccess, type GoogleService } from '@devflow/core/google/config'
import { setFileStore } from '@devflow/core/google/fileStore'
import { connectServices, forgetGoogle, touch, useGoogle, useFileStore } from '@devflow/kit/google/google'
import { openGoogleDownload } from '@devflow/kit/downloads/DownloadForm'
import type { GoogleFormats } from '@devflow/core/export/google'
import { downloadGoogle } from '@devflow/kit/downloads/downloads'
import { DRIVE_FAMILIES, EVENT_FORMATS, MAIL_FORMATS, PEOPLE_FORMATS, downloadItem, pickedFormat } from '@devflow/kit/downloads/formats'
import { useSharedWith } from '@devflow/kit/data/format'
import { GOOGLE } from '@devflow/kit/routing/nav'
import { href } from '@devflow/kit/routing/router'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { Avatar, Button, ButtonLink, IconButton, Menu, Segmented, Select, type MenuEntry } from '@devflow/ui'
import { SetGroup, SetNote, SetRow, SetSection } from '@devflow/ui/SettingRows'

const ICONS: Record<GoogleService, React.ComponentType<{ size?: number }>> = { drive: HardDrive, docs: FileSpreadsheet, calendar: CalendarDays, gmail: Mail, photos: Image, contacts: Contact, forms: ClipboardList }
/** What a whole service can be downloaded as. */
const OF: Partial<Record<GoogleService, { as: keyof GoogleFormats; formats: MenuEntry<string>[] }>> = { drive: { as: 'files', formats: DRIVE_FAMILIES }, docs: { as: 'files', formats: DRIVE_FAMILIES }, gmail: { as: 'mail', formats: MAIL_FORMATS() }, calendar: { as: 'events', formats: EVENT_FORMATS }, contacts: { as: 'people', formats: PEOPLE_FORMATS } }
const ACCESS: { value: AgentAccess; label: string; description: string }[] = [
  { value: 'ask', label: 'Read, ask before changes', description: 'Changes wait in Approvals' },
  { value: 'read', label: 'Read only', description: 'Read only' },
  { value: 'off', label: 'No access', description: 'Agents can’t use it at all' },
]

/**
 * Settings → Connections: Google services, connected one by one (Google asks only for that service's
 * permission) or all in one sign-in, what agents may do with each, and where attached files are kept.
 */
function Connections() {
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
  const all = SERVICE_IDS.filter(s => serviceOn(s)), rest = all.filter(s => !google?.services.includes(s))
  const allRow = rest.length > 1 && (
    <SetRow icon={<Plug size={16} />} title={google ? 'Connect the rest' : 'Connect everything'}>
      <Button size="s" variant="primary" icon={<Plug size={13} />} loading={busy === 'all'} disabled={!clientId || !!busy} onClick={() => connect(rest)}>Connect all</Button>
    </SetRow>
  )
  return (
    <>
      {!clientId && <ClientSetup onSaved={setId} />}
      <SetGroup label="Google services">
        {google && (
          <SetRow icon={<Avatar login={null} name={google.name ?? google.email} url={google.picture} />} title={google.name ?? google.email} hint={google.email}>
            <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Disconnect Google?', `Turns off every Google service on this computer${shared ? `, in ${shared} too` : ''}. Files in Drive stay there.`, 'Disconnect', () => disconnectGoogle())}>Disconnect</Button>
          </SetRow>
        )}
        {!!google?.services.length && (
          <SetRow icon={<Download size={16} />} title="Download from Google"><Button size="s" onClick={() => openGoogleDownload(google)}>Download…</Button></SetRow>
        )}
        {allRow}
        {all.map(s => {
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
          <SetRow id="drive-files" icon={<FolderSearch size={16} />} title="Files DevFlow can see in your Drive" hint={seesWholeDrive(google) ? 'All of it. Agents with Drive or Docs access can read it too.' : 'Only files it made.'}>
            <Segmented size="s" label="Files DevFlow can see in your Drive" value={seesWholeDrive(google) ? 'all' : 'own'} options={[{ value: 'own', label: 'Its own' }, { value: 'all', label: 'Whole Drive' }]}
              onChange={v => { if (v === 'all') void connectServices([google.services.includes('drive') ? 'drive' : 'docs'], { wholeDrive: true }); else void leaveWholeDrive().then(() => { forgetGoogle(); touch('files') }) }} />
          </SetRow>
        )}
        {google?.services.includes('calendar') && (
          <SetRow id="google-dates" icon={<CalendarCheck size={16} />} title="Due dates and roadmap in Google Calendar" hint="Syncs both ways."
            below={<DeadlineSwitch part="status" />}><DeadlineSwitch part="switch" label="Due dates and roadmap in Google Calendar" /></SetRow>
        )}
        {serviceOn('drive') && <SetRow id="google-attached" icon={<Paperclip size={16} />} title="Keep attached files in">
          {google?.services.includes('drive')
            ? <Segmented size="s" label="Keep attached files in" value={store} onChange={v => setFileStore(v as 'github' | 'drive')} options={[{ value: 'github', label: 'GitHub' }, { value: 'drive', label: 'Drive' }]} />
            : <span className="set-hint">Connect Drive to choose</span>}
        </SetRow>}
      </SetGroup>
      {clientId && clientId !== GOOGLE_CLIENT_ID && <SetNote>Using your own Google client. <button type="button" className="link-btn" onClick={async () => { await setClientId(null); setId(await getClientId()) }}>Use DevFlow’s</button></SetNote>}
    </>
  )
}

export const ConnectionsPanel = () => <SetSection id="connections" title="Google"><Connections /></SetSection>

/** For a build without DevFlow's Google client (a fork, or development): paste one of your own. */
function ClientSetup({ onSaved }: { onSaved: (id: string) => void }) {
  const [id, setId] = useState('')
  const url = redirectUrl()
  return (
    <div className="notice amber conn-setup">
      <Link2 size={15} />
      <div>
        <strong>No Google client yet.</strong> In Google Cloud, create an OAuth client of type “Web application”,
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
