import { useState } from 'react'
import { CalendarDays, CloudOff, LogOut, Mail } from 'lucide-react'
import { disconnectGoogle, needsMoreAccess, serviceOn } from '@devflow/core/google/auth'
import { SERVICES, type GoogleService } from '@devflow/core/google/config'
import { connectServices, useGoogle } from '@devflow/kit/google/google'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { PHONE } from '@devflow/kit/routing/thisPhone'
import { Avatar, Button } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'

const ON_PHONE = [
  { id: 'calendar', icon: CalendarDays, hint: 'Your events, in Overview and Routine.' },
  { id: 'gmail', icon: Mail, hint: 'Unread mail in Overview, and new mail in Notifications.' },
] as const

/** Settings → Google on the phone: only the two services it shows something of. What agents may do and where files are kept is the computer's. */
export function PhoneConnections() {
  const google = useGoogle(), [busy, setBusy] = useState<GoogleService | null>(null)
  const panel = (children: React.ReactNode) => <SetSection id="connections" title="Google"><SetGroup label="Google services">{children}</SetGroup></SetSection>
  if (!PHONE.current?.google) return panel(<SetRow icon={<CloudOff size={16} />} title="Google isn’t set up in this app yet" hint="Calendar and Gmail still work in DevFlow on your computer." />)
  if (google === undefined) return null
  const connect = async (s: GoogleService) => { setBusy(s); await connectServices([s]); setBusy(null) }
  return panel(<>
    {google && (
      <SetRow icon={<Avatar login={null} name={google.name ?? google.email} url={google.picture} />} title={google.name ?? google.email} hint={google.email}>
        <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Disconnect Google?', 'Events and mail leave this phone. DevFlow on your computer may have to sign in to Google again.', 'Disconnect', () => disconnectGoogle())}>Disconnect</Button>
      </SetRow>
    )}
    {ON_PHONE.filter(s => serviceOn(s.id)).map(({ id, icon: Icon, hint }) => {
      const on = !!google?.services.includes(id), more = on && needsMoreAccess(google, id), last = google?.services.length === 1
      return (
        <SetRow key={id} icon={<Icon size={16} />} on={on} title={<>{SERVICES[id].label}{on && <span className="set-on">On</span>}</>} hint={hint}>
          {on && !more
            // Turning off the last one is disconnecting, which is asked first, above.
            ? !last && <Button size="s" onClick={() => disconnectGoogle(id)}>Turn off</Button>
            : <Button size="s" loading={busy === id} disabled={!!busy} onClick={() => connect(id)}>{more ? 'Allow more' : 'Connect'}</Button>}
        </SetRow>
      )
    })}
  </>)
}
