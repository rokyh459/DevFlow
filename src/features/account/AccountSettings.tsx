import React, { useState } from 'react'
import { Accessibility, ArrowUpRight, AtSign, Bell, Bot, Briefcase, Building2, CreditCard, Eye, EyeOff, ExternalLink, FlaskConical, Globe, Heart, KeyRound, Link2, Mail, MapPin, Palette, Pencil, Pin, ShieldCheck, Smile, Text, UserRound, type LucideIcon } from 'lucide-react'
import { emails, type Profile } from '../../core/github/account'
import { confirmAction } from '../../app/FormDialog'
import { Avatar, Button, ButtonLink, Ghost, Pill, Segmented } from '../../ui'
import { SetGroup } from '../settings/parts'
import { ScopeNotice, useScope } from '../github/ScopeNotice'
import { editLinks, editProfile, editStatus } from './forms'
import { EMAILS } from './samples'
import { accountAct, External, useAccount, useSeen, webUrl } from './shared'

/** GitHub has no way for an app to change these, so they open there. What people look for most comes first. */
const THERE: [LucideIcon, string, string, string][] = [
  [ShieldCheck, 'Security', 'Password, passkeys and two-factor.', 'settings/security'],
  [KeyRound, 'Keys', 'SSH and GPG keys your computers push with.', 'settings/keys'],
  [Bell, 'Notifications', 'What GitHub emails you about.', 'settings/notifications'],
  [CreditCard, 'Billing', 'Usage, payment and upgrades.', 'settings/billing'],
  [Bot, 'Copilot', 'Your plan and what Copilot may do.', 'settings/copilot'],
  [Palette, 'Appearance', 'The theme of github.com.', 'settings/appearance'],
  [Accessibility, 'Accessibility', 'Motion, contrast and shortcuts.', 'settings/accessibility'],
  [FlaskConical, 'Feature preview', 'Try what GitHub is working on.', 'settings/feature_preview'],
  [Heart, 'Sponsors', 'Who you sponsor, and who sponsors you.', 'sponsors/accounts'],
  [Building2, 'Enterprises', 'Enterprise accounts you belong to.', 'settings/enterprises'],
]
const short = (url: string) => url.replace(/^https?:\/\/(www\.)?|\/$/g, '')

/** The one row of this page: what it is, what it's set to, and what changes it. Every card has it, so all of them share the same columns. */
function Line({ icon: Icon, label, hint, action, children }: { icon: LucideIcon; label: string; hint?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="acc-line">
      <Icon size={16} aria-hidden="true" /><span className="acc-label">{label}</span>
      <div className="acc-value">{children || <span className="faint">Not set</span>}{hint && <p>{hint}</p>}</div>
      {action && <div className="acc-action">{action}</div>}
    </div>
  )
}
const Web = ({ url }: { url: string }) => { const to = webUrl(url); return to ? <External href={to}>{short(url)}</External> : <>{url}</> }

/** The person's details, what else their profile shows, their emails, then the way to what only github.com can change. */
export function AccountSettings({ profile: p, ghost }: { profile: Profile; ghost: boolean }) {
  return (
    <div className="acc-settings">
      <ScopeNotice scope="user" />
      <Ghost on={ghost}><SetGroup title="Details" actions={<Button size="s" icon={<Pencil size={13} />} onClick={() => editProfile(p)}>Edit details</Button>}>
        <Line icon={UserRound} label="Name"><span className="acc-me"><Avatar login={p.login} url={p.avatar} size="l" /><span>{p.name || p.login}</span><span className="faint">@{p.login}{p.pronouns && ` · ${p.pronouns}`}</span></span></Line>
        <Line icon={Text} label="Bio">{p.bio}</Line>
        <Line icon={Building2} label="Company">{p.company}</Line>
        <Line icon={MapPin} label="Location">{p.location}</Line>
        <Line icon={Globe} label="Website">{p.blog && <Web url={p.blog} />}</Line>
        <Line icon={AtSign} label="X username">{p.twitter && `@${p.twitter}`}</Line>
        <Line icon={Briefcase} label="For hire">{p.hireable ? 'Yes, shown on your profile' : 'No'}</Line>
      </SetGroup></Ghost>
      <Ghost on={ghost}><SetGroup title="Also on your profile">
        <Line icon={Smile} label="Status" hint={p.status?.busy && 'Busy: people see you may be slow to answer.'} action={<Button size="s" onClick={() => editStatus(p)}>{p.status ? 'Change' : 'Set'}</Button>}>{p.status && ([p.status.emoji, p.status.message].filter(Boolean).join(' ') || 'Busy')}</Line>
        <Line icon={Link2} label="Links" action={<Button size="s" onClick={() => editLinks(p)}>{p.socials.length ? 'Change' : 'Add'}</Button>}>{p.socials.length > 0 && <ul className="acc-links">{p.socials.map(s => <li key={s.url}><Web url={s.url} /></li>)}</ul>}</Line>
        <Line icon={Pin} label="Pins" action={<ButtonLink size="s" href={`https://github.com/${p.login}`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />} aria-label="Change pins on GitHub">Change</ButtonLink>}>{p.pins.length > 0 && p.pins.map(x => x.name).join(', ')}</Line>
      </SetGroup></Ghost>
      <Emails />
      <SetGroup title="Only on github.com">
        <div className="acc-there">{THERE.map(([Icon, title, hint, path]) => (
          <a key={title} className="acc-line" href={`https://github.com/${path}`} target="_blank" rel="noreferrer">
            <Icon size={16} aria-hidden="true" /><span className="acc-label">{title}</span><span className="acc-value">{hint}</span><ArrowUpRight className="acc-action" size={14} aria-hidden="true" />
          </a>))}</div>
      </SetGroup>
    </div>
  )
}

/** Every address, and who sees the first. */
function Emails() {
  const allowed = useScope('user')
  const r = useAccount(allowed ? 'emails' : 'emails-off', () => (allowed ? emails() : Promise.resolve([])))
  const [busy, setBusy] = useState(false)
  const seen = useSeen('emails', allowed ? r.data : undefined, EMAILS), list = r.data ?? (r.error ? [] : seen)
  const primary = list.find(e => e.primary)
  if (!allowed || (!primary && !r.error)) return null
  const save = async (visibility: 'public' | 'private') => { setBusy(true); await accountAct('account.email.visibility', { visibility }); setBusy(false) }
  const change = (v: string) => (v === 'public' ? confirmAction('Show your email to everyone?', `${primary!.email} can then be shown on your public GitHub profile.`, 'Make it public', () => save('public')) : void save('private'))
  return (
    <Ghost on={!r.data && !r.error}><SetGroup title="Email">
      {r.error ? <Line icon={Mail} label="Emails" action={<Button size="s" onClick={r.reload}>Try again</Button>}>{r.error}</Line> : <>
        {[...list].sort((a, b) => Number(b.primary) - Number(a.primary)).map(e => {
          const hidden = e.email.endsWith('@users.noreply.github.com')
          return <Line key={e.email} icon={hidden ? EyeOff : Mail} label={e.primary ? 'Primary' : hidden ? 'For commits' : 'Other'} hint={hidden ? 'From GitHub, to keep your real address out of commits.' : undefined} action={!e.verified && <Pill tone="amber">Not verified</Pill>}>{e.email}</Line>
        })}
        {primary && <Line icon={Eye} label="Visible to" action={<span aria-busy={busy}><Segmented size="s" label="Who sees your primary email" value={primary.visibility === 'public' ? 'public' : 'private'} onChange={v => { if (!busy && v !== (primary.visibility ?? 'private')) change(v) }} options={[{ value: 'private', label: 'Private' }, { value: 'public', label: 'Public' }]} /></span>}>
          {primary.visibility === 'public' ? 'Anyone who opens your profile' : 'Only you'}
        </Line>}
      </>}
    </SetGroup></Ghost>
  )
}
