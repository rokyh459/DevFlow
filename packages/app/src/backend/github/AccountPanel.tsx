import React from 'react'
import { LogOut } from 'lucide-react'
import { setAuth } from '@devflow/core/session'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { useAuth, useSharedWith } from '@devflow/kit/data/format'
import { useBackup } from '../../layout/useBackup'
import { Avatar, Button } from '@devflow/ui'
import { SetGroup, SetNote, SetRow, SetSection } from '@devflow/ui/SettingRows'

/** Settings → GitHub: who is signed in. */
export function AccountPanel() {
  const auth = useAuth()
  const shared = useSharedWith()
  const { waiting } = useBackup()
  if (!auth) return null
  return (
    <SetSection id="account" title="GitHub">
      <SetGroup>
        <SetRow icon={<Avatar login={auth.login} url={auth.avatarUrl} />} title={auth.name || auth.login} hint={`@${auth.login} · ${auth.method === 'oauth' ? 'signed in with GitHub' : 'with a token you pasted'}`}>
          <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Sign out?', `${shared ? `This signs out ${shared} too. ` : ''}Backup and agents stop until you sign in again. Your work stays here and in the backup repo.${waiting ? ' Some changes aren’t backed up yet.' : ''}`, 'Sign out', () => setAuth(null))}>Sign out</Button>
        </SetRow>
      </SetGroup>
      {auth.method === 'oauth' && <SetNote>Organisation repo missing? An owner has to <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer">approve DevFlow</a>.</SetNote>}
    </SetSection>
  )
}
