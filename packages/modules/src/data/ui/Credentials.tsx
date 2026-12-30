import React, { useState } from 'react'
import { Copy, Eye, EyeOff, KeyRound, Pencil } from 'lucide-react'
import { ENGINES, type DbServer } from '@devflow/core/databases/client'
import { connectionUrl, endpoint, envLines, terminalCommand } from '@devflow/core/databases/url'
import { useUi } from '@devflow/kit/data/state'
import { Button, IconButton, WindowForm, openWindow } from '@devflow/ui'
import { openServerForm } from './ServerForm'

/** What an app needs to connect: each part on its own, and all of it as a URL, .env lines and a terminal command. */
export const openCredentials = (server: DbServer, database?: string | null) =>
  openWindow(close => <Credentials server={server} database={database} onClose={close} />, { id: `db-credentials:${server.id}:${database ?? ''}`, icon: <KeyRound size={16} /> })

const DOTS = '••••••••••••'
const copy = (label: string, value: string) => navigator.clipboard.writeText(value).then(() => useUi.getState().toast({ text: `Copied the ${label}` }), () => useUi.getState().toast({ text: 'It couldn’t be copied', tone: 'error' }))

function Credentials({ server: s, database, onClose }: { server: DbServer; database?: string | null; onClose: () => void }) {
  const [shown, setShown] = useState(false)
  const storage = s.engine === 's3'
  const inDatabase = ['mongodb', 'redis'].includes(s.engine) ? database : database || s.database
  // The secret is replaced where it is written, not by looking for its text: it could be a common word.
  const mask = { ...s, password: s.password && 'PASSWORD' }
  const hide = (make: (x: DbServer) => string) => (shown || !s.password ? make(s) : make(mask).replace('PASSWORD', DOTS))
  const parts: [string, string, boolean?][] = s.engine === 'sqlite' ? [['File', s.host]] : [
    ...(storage ? [['Endpoint', endpoint(s)], ['Region', s.database || 'us-east-1']] : [['Host', s.host], ['Port', String(s.port)]]) as [string, string][],
    [storage ? 'Access key' : 'User', s.user], [storage ? 'Secret key' : 'Password', s.password, true],
    ...(storage ? (s.bucket || database ? [['Bucket', s.bucket || database!]] : []) : inDatabase ? [['Database', inDatabase]] : []) as [string, string][],
    ...(s.engine === 'mongodb' && s.user ? [['Sign-in database', s.database || 'admin']] : []) as [string, string][],
  ]
  const blocks: [string, (x: DbServer) => string][] = [
    ...(storage ? [] : [['Connection URL', (x: DbServer) => connectionUrl(x, inDatabase)] as [string, (x: DbServer) => string]]),
    ['.env', x => envLines(x, inDatabase)], ['Terminal', x => terminalCommand(x, inDatabase)],
  ]
  return (
    <WindowForm title="Credentials" name={s.name} description={`${s.name} · ${ENGINES[s.engine].label}`} onSubmit={e => { e.preventDefault(); onClose() }}
      footer={<>
        {s.password && <Button variant="ghost" className="db-row-delete" icon={shown ? <EyeOff size={14} /> : <Eye size={14} />} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide secrets' : 'Show secrets'}</Button>}
        <Button variant="ghost" icon={<Pencil size={14} />} onClick={() => { onClose(); openServerForm({ server: s }) }}>Edit</Button>
        <Button type="submit" variant="primary">Done</Button>
      </>}>
      <div className="db-cred">
        <dl className="db-cred-parts">
          {parts.map(([label, value, secret]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd data-secret={secret || undefined} className={value ? undefined : 'faint'}>{!value ? 'None' : secret && !shown ? DOTS : value}</dd>
              {value && <IconButton small label={`Copy the ${label.toLowerCase()}`} onClick={() => copy(label.toLowerCase(), value)}><Copy size={14} /></IconButton>}
            </div>
          ))}
        </dl>
        {blocks.map(([label, make]) => (
          <section key={label} aria-label={label}>
            <header><h3 className="label">{label}</h3><Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={() => copy(label === '.env' ? '.env lines' : label.toLowerCase(), make(s))}>Copy</Button></header>
            <pre data-secret>{hide(make)}</pre>
          </section>
        ))}
      </div>
    </WindowForm>
  )
}
