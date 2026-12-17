import React from 'react'
import { AtSign, Building2, Clock, Cog, ExternalLink, Github, GitFork, Link2, Lock, MapPin, RefreshCw, Smile, Star, Users } from 'lucide-react'
import * as account from '../../core/github/account'
import { useAuth, useNow } from '../../app/format'
import { href, navigate, useRoute } from '../../app/router'
import { Page } from '../../app/Shell'
import { projectHref } from '../../app/hooks'
import { Avatar, Button, ButtonLink, IconButton, Pill, Skeleton, TabNav } from '../../ui'
import { HeatmapCard } from '../home/github'
import { editProfile, editStatus } from './forms'
import { Boards, Gists, Organizations, Packages, People, Repositories, Stars } from './lists'
import { AccountSettings } from './AccountSettings'
import { External, Language, Problem, refreshAccount, useAccount, useProjectOf, webUrl } from './shared'
import '../github/github.css'
import './account.css'

type Tab = 'overview' | 'repositories' | 'stars' | 'gists' | 'projects' | 'packages' | 'organizations' | 'people' | 'settings'

/** #/github/<tab>: the person's own GitHub account, what github.com has behind their picture. */
export function AccountPage() {
  const auth = useAuth()
  const route = useRoute()
  const p = useAccount('profile', () => account.profile())
  if (!auth) return null
  const d = p.data
  const tabs: [Tab, string, number?][] = [['overview', 'Overview'], ['repositories', 'Repositories', d?.repos], ['stars', 'Stars', d?.stars ?? undefined], ['gists', 'Gists', d?.gists], ['projects', 'Projects'], ['packages', 'Packages'], ['organizations', 'Organizations'], ['people', 'People', d?.followers], ['settings', 'Settings']]
  const tab = tabs.find(([id]) => id === route.path[1])?.[0] ?? 'overview'
  const body = { repositories: () => <Repositories login={auth.login} />, stars: () => <Stars />, gists: () => <Gists />, projects: () => <Boards />, packages: () => <Packages />, organizations: () => <Organizations />, people: () => <People /> }
  return (
    <Page title="GitHub" icon={Github}
      actions={<><IconButton small label="Get the latest from GitHub" onClick={refreshAccount}><RefreshCw size={15} className={p.loading ? 'spin' : undefined} /></IconButton>
        <ButtonLink size="s" href={`https://github.com/${auth.login}`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>Open profile</ButtonLink></>}
      tabs={<TabNav label="GitHub account" items={tabs.map(([id, label, count]) => ({ href: href(id === 'overview' ? 'github' : `github/${id}`), label, current: tab === id, count: count || undefined }))} />}>
      <div key={tab} className="stack">
        {tab !== 'overview' && tab !== 'settings' ? body[tab]()
          : p.error && !d ? <Problem error={p.error} retry={p.reload} /> : !d ? <Skeleton rows={8} />
          : tab === 'settings' ? <AccountSettings profile={d} /> : <Overview profile={d} />}
      </div>
    </Page>
  )
}

function Overview({ profile: p }: { profile: account.Profile }) {
  return (
    <div className="acc-overview">
      <ProfileCard profile={p} />
      <div className="acc-main">
        {p.pins.length > 0 && <section className="section"><div className="section-head"><h2>Pinned</h2></div><div className="acc-pins">{p.pins.map(x => <PinCard key={x.url} pin={x} />)}</div></section>}
        <HeatmapCard login={p.login} />
      </div>
    </div>
  )
}

const PROVIDERS: Record<string, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', youtube: 'YouTube', instagram: 'Instagram', mastodon: 'Mastodon', bluesky: 'Bluesky', twitch: 'Twitch', reddit: 'Reddit', twitter: 'X', npm: 'npm' }

function ProfileCard({ profile: p }: { profile: account.Profile }) {
  const now = new Date(useNow(30_000)), off = -now.getTimezoneOffset()
  const site = p.blog && webUrl(p.blog)
  return (
    <aside className="acc-card" aria-label="Your profile">
      <div className="acc-id">
        <Avatar login={p.login} url={p.avatar} size="l" />
        <div><h2>{p.name || p.login}</h2><p className="muted">@{p.login}{p.pronouns && ` · ${p.pronouns}`}</p></div>
      </div>
      <button type="button" className="acc-status" onClick={() => editStatus(p)}>
        {p.status ? <><span aria-hidden="true">{p.status.emoji || '💬'}</span><span className="acc-status-text">{p.status.message || (p.status.busy ? 'Busy' : 'Status set')}</span>{p.status.busy && <Pill tone="amber">Busy</Pill>}</> : <><Smile size={15} /><span className="acc-status-text">Set status</span></>}
      </button>
      {p.bio && <p className="acc-bio">{p.bio}</p>}
      <p className="acc-follow"><Users size={14} aria-hidden="true" /><a href={href('github/people')}><b>{p.followers.toLocaleString()}</b> followers</a><a href={href('github/people', { show: 'following' })}><b>{p.following.toLocaleString()}</b> following</a></p>
      <ul className="acc-facts">
        {p.company && <li><Building2 size={14} aria-label="Company" /><span>{p.company}</span></li>}
        {p.location && <li><MapPin size={14} aria-label="Location" /><span>{p.location}</span></li>}
        <li><Clock size={14} aria-label="Your time" /><span>{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} <span className="faint">UTC{off < 0 ? '−' : '+'}{String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:{String(Math.abs(off) % 60).padStart(2, '0')}</span></span></li>
        {p.blog && <li><Link2 size={14} aria-label="Website" />{site ? <External href={site}>{p.blog.replace(/^https?:\/\/|\/$/g, '')}</External> : <span>{p.blog}</span>}</li>}
        {p.twitter && <li><AtSign size={14} aria-label="X" /><External href={`https://x.com/${encodeURIComponent(p.twitter)}`}>{p.twitter}</External></li>}
        {p.socials.filter(s => webUrl(s.url)).map(s => <li key={s.url}><Link2 size={14} aria-hidden="true" /><External href={webUrl(s.url)!}>{PROVIDERS[s.provider] ?? s.url.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</External></li>)}
      </ul>
      <div className="acc-buttons"><Button small onClick={() => editProfile(p)}>Edit profile</Button><IconButton small label="Account settings" onClick={() => navigate('github/settings')}><Cog size={15} /></IconButton></div>
    </aside>
  )
}

function PinCard({ pin: p }: { pin: account.Pin }) {
  const project = useProjectOf()(p.fullName)
  return (
    <article className="item-card acc-pin">
      <h3>{project ? <a className="stretched" href={href(projectHref(project, 'github'))}>{p.name}</a> : <a className="stretched" href={p.url} target="_blank" rel="noreferrer">{p.name}</a>}{p.private && <Pill outline><Lock size={11} />Private</Pill>}</h3>
      <p>{p.description || <span className="faint">No description</span>}</p>
      <footer>{p.language && <Language name={p.language.name} color={p.language.color} />}{p.stars > 0 && <span><Star size={13} aria-label="Stars" />{p.stars.toLocaleString()}</span>}{p.forks > 0 && <span><GitFork size={13} aria-label="Forks" />{p.forks.toLocaleString()}</span>}</footer>
    </article>
  )
}
