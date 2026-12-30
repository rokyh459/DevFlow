import React, { useState, type ReactNode } from 'react'
import { Plug, RefreshCw, TriangleAlert } from 'lucide-react'
import { type GoogleError } from '@devflow/core/google/auth'
import { type GoogleService } from '@devflow/core/google/config'
import { connectServices } from './google'
import { Button } from '@devflow/ui'

export function Connect({ services, wholeDrive, children, variant = 'primary', size }: { services: GoogleService[]; wholeDrive?: boolean; children: ReactNode; variant?: 'primary' | 'secondary'; size?: 's' }) {
  const [busy, setBusy] = useState(false)
  return <Button variant={variant} size={size} icon={<Plug size={14} />} loading={busy} onClick={async () => { setBusy(true); await connectServices(services, { wholeDrive }); setBusy(false) }}>{children}</Button>
}

/** Something from Google couldn't be read: why, and the way out. */
export function Trouble({ error, service, retry }: { error: Error; service: GoogleService; retry: () => void }) {
  const signIn = (error as GoogleError).code === 'reconnect'
  return (
    <div className="notice amber" role="alert"><TriangleAlert size={15} />
      <div className="g-trouble"><span>{signIn ? 'Sign in to Google again.' : /quota|rate limit|\(429\)|too many requests/i.test(error.message) ? 'Too many requests. Try again in a minute.' : error.message}</span>
        {signIn ? <Connect size="s" services={[service]}>Sign in to Google</Connect> : <Button size="s" icon={<RefreshCw size={13} />} onClick={retry}>Try again</Button>}</div>
    </div>
  )
}
