import React from 'react'
import { KeyRound } from 'lucide-react'
import { allows } from '../../core/github/scopes'
import type { Scope } from '../../core/github/config'
import { setAuth } from '../../core/session'
import { useAuth } from '../../app/format'
import { confirmAction } from '../../app/FormDialog'
import { Button } from '../../ui'

const WHAT: Record<Scope, string> = {
  repo: 'repos', workflow: 'workflow files', notifications: 'notifications', project: 'Projects boards', security_events: 'security alerts', 'read:org': 'your organisations’ teams',
  user: 'changes to your profile', gist: 'gists', 'read:packages': 'packages',
}

/** Whether the sign-in may do this; undefined while it loads. Unknown scopes count as allowed. */
export function useScope(scope: Scope) {
  const auth = useAuth()
  return auth === undefined ? undefined : allows(auth?.scopes, scope)
}

/**
 * Says that the sign-in doesn't allow something yet, and how to fix it: sign in again (a code sign-in asks for every
 * scope DevFlow uses), or for a pasted token, which scope to add to it. Nothing when it is allowed.
 */
export function ScopeNotice({ scope, children }: { scope: Scope; children?: React.ReactNode }) {
  const auth = useAuth()
  if (!auth || allows(auth.scopes, scope)) return null
  return (
    <div className="notice amber gh-scope">
      <KeyRound size={15} />
      <span>{children ?? `Your GitHub sign-in doesn’t allow ${WHAT[scope]} yet.`} {auth.method === 'token' ? <>Give your token the <code>{scope}</code> scope, then sign in with it again.</> : 'Sign in again once to allow it.'}</span>
      {auth.method === 'oauth' && <Button small onClick={() => confirmAction('Sign in to GitHub again?', 'DevFlow signs you out, and GitHub then asks you to allow what it needs. Everything stays in this browser and in the backup repo.', 'Sign in again', () => setAuth(null))}>Sign in again</Button>}
    </div>
  )
}
