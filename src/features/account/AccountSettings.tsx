import React, { useState } from 'react'
import { Accessibility, Bell, Bot, Building2, CreditCard, ExternalLink, FlaskConical, Heart, KeyRound, Link2, Mail, Palette, Pin, ShieldCheck, Smile, UserRound, type LucideIcon } from 'lucide-react'
import { emails, type Profile } from '../../core/github/account'
import { confirmAction } from '../../app/FormDialog'
import { Button, ButtonLink, Segmented } from '../../ui'
import { SetGroup, SetNote, SetRow } from '../settings/parts'
import { ScopeNotice, useScope } from '../github/ScopeNotice'
import { editLinks, editProfile, editStatus } from './forms'
import { accountAct, useAccount } from './shared'

/** GitHub has no way for an app to change these, so they open there. */
const THERE: [LucideIcon, string, string, string][] = [
  [Pin, 'Pinned repositories', 'Choose and order what your profile shows first.', '{login}'],
  [ShieldCheck, 'Password and sign-in', 'Password, passkeys, two-factor sign-in.', 'settings/security'],
  [KeyRound, 'SSH and GPG keys', 'Keys your computers push with.', 'settings/keys'],
  [Bell, 'Notifications', 'What GitHub emails you about.', 'settings/notifications'],
  [Palette, 'Appearance', 'The theme of github.com.', 'settings/appearance'],
  [Accessibility, 'Accessibility', 'Motion, contrast and shortcuts on github.com.', 'settings/accessibility'],
  [Bot, 'Copilot', 'Your plan and what Copilot may do.', 'settings/copilot'],
  [FlaskConical, 'Feature preview', 'Try what GitHub is working on.', 'settings/feature_preview'],
  [CreditCard, 'Billing and plan', 'Usage, payment and upgrades.', 'settings/billing'],
  [Heart, 'Sponsors', 'Who you sponsor, and who sponsors you.', 'sponsors/accounts'],
  [Building2, 'Enterprises', 'Enterprise accounts you belong to.', 'settings/enterprises'],
]

export function AccountSettings({ profile: p }: { profile: Profile }) {
  return (
    <div className="acc-settings">
      <ScopeNotice scope="user" />
      <SetGroup title="Profile">
        <SetRow icon={<UserRound size={16} />} title="Public profile" hint={[p.name, p.bio, p.location].filter(Boolean).join(' · ') || 'Name, bio, company, location and website.'}><Button size="s" onClick={() => editProfile(p)}>Edit</Button></SetRow>
        <SetRow icon={<Smile size={16} />} title="Status" hint={p.status ? `${p.status.emoji} ${p.status.message}`.trim() || 'Busy' : 'Not set'}><Button size="s" onClick={() => editStatus(p)}>{p.status ? 'Change' : 'Set'}</Button></SetRow>
        <SetRow icon={<Link2 size={16} />} title="Links" hint={p.socials.length ? p.socials.map(s => s.url.replace(/^https?:\/\/(www\.)?/, '')).join(' · ') : 'Up to four links to you elsewhere.'}><Button size="s" onClick={() => editLinks(p)}>Edit</Button></SetRow>
      </SetGroup>
      <Emails />
      <SetGroup title="On github.com">
        {THERE.map(([Icon, title, hint, path]) => <SetRow key={title} icon={<Icon size={16} />} title={title} hint={hint}><ButtonLink size="s" variant="ghost" href={`https://github.com/${path.replace('{login}', p.login)}`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />} aria-label={`${title} on GitHub`}>Open</ButtonLink></SetRow>)}
      </SetGroup>
      <SetNote>GitHub doesn’t let apps change these, so they open on its own site.</SetNote>
    </div>
  )
}

function Emails() {
  const allowed = useScope('user')
  const r = useAccount(allowed ? 'emails' : 'emails-off', () => (allowed ? emails() : Promise.resolve([])))
  const [busy, setBusy] = useState(false)
  const primary = r.data?.find(e => e.primary)
  if (!allowed || (r.data && !primary)) return null
  const save = async (visibility: 'public' | 'private') => { setBusy(true); await accountAct('account.email.visibility', { visibility }); setBusy(false) }
  const change = (v: string) => (v === 'public' ? confirmAction('Show your email to everyone?', `${primary!.email} can then be shown on your public GitHub profile.`, 'Make it public', () => save('public')) : void save('private'))
  const others = r.data?.filter(e => !e.primary) ?? []
  return (
    <SetGroup title="Email">
      <SetRow icon={<Mail size={16} />} title={primary?.email ?? 'Your email'} hint={r.error ?? (primary ? `Primary${primary.verified ? '' : ', not verified'}${others.length ? ` · also ${others.map(e => e.email).join(', ')}` : ''}` : 'Reading…')}>
        {r.error ? <Button size="s" onClick={r.reload}>Try again</Button> : primary && <span aria-busy={busy}><Segmented size="s" label="Who sees your primary email" value={primary.visibility === 'public' ? 'public' : 'private'} onChange={v => { if (!busy && v !== (primary.visibility ?? 'private')) change(v) }} options={[{ value: 'private', label: 'Private' }, { value: 'public', label: 'Public' }]} /></span>}
      </SetRow>
    </SetGroup>
  )
}
