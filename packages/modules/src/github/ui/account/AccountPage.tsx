import React from 'react'
import { AtSign, Building2, Clock, Cog, ExternalLink, GitFork, Link2, Lock, MapPin, Plus, RefreshCw, Smile, Star, Users } from 'lucide-react'
import * as account from '@devflow/core/github/account'
import { useAuth, useNow } from '@devflow/kit/data/format'
import { GITHUB, navPath } from '@devflow/kit/routing/nav'
import { href, navigate, useRoute } from '@devflow/kit/routing/router'
import { Page } from '@devflow/kit/layout/Page'
import { projectHref } from '@devflow/kit/data/hooks'
import { Avatar, Button, ButtonLink, IconButton, Ghost, Pill } from '@devflow/ui'
import { HeatmapCard } from '../Home'
import { editProfile, editStatus } from './forms'
import { Boards, Gists, Organizations, Packages, People, Repositories, Stars } from './lists'
import { BoardPage, newBoard } from './board'
import { Notifications, Work } from './inbox'
import { Search } from './search'
import { AccountSettings } from './AccountSettings'
import { PROFILE } from './samples'
import { External, Language, Problem, refreshAccount, useAccount, useProjectOf, useSeen, webUrl } from './shared'
import '../github.css'
import './account.css'

/** Where each page is on github.com. */
const THERE: Record<string, (login: string) => string> = {
  github: l => `github.com/${l}`, 'github/notifications': () => 'github.com/notifications', 'github/pulls': () => 'github.com/pulls', 'github/issues': () => 'github.com/issues', 'github/search': () => 'github.com/search',
  'github/repositories': l => `github.com/${l}?tab=repositories`, 'github/stars': l => `github.com/${l}?tab=stars`, 'github/gists': l => `gist.github.com/${l}`, 'github/projects': l => `github.com/${l}?tab=projects`,
  'github/packages': l => `github.com/${l}?tab=packages`, 'github/organizations': () => 'github.com/settings/organizations', 'github/people': l => `github.com/${l}?tab=followers`, 'github/settings': () => 'github.com/settings/profile',
}

/** #/github/<page>: the person's own GitHub account, what github.com has behind their picture. Each part is a page in the sidebar's GitHub group. */
export function AccountPage() {
  const auth = useAuth()
  const route = useRoute()
  const nav = GITHUB.find(n => n.path === navPath(route.path)) ?? GITHUB[0]
  const page = nav.path.split('/')[1] ?? 'overview'
  const p = useAccount('profile', () => account.profile())
  // The profile's own numbers leave out private ones and repos shared with the person, so these two are counted from their lists.
  const counted = page === 'repositories' ? 'repos' : page === 'gists' ? 'gists' : null
  const list = useAccount<unknown[]>(counted ?? 'uncounted', () => (counted ? account[counted]() : Promise.resolve([])))
  const seen = useSeen('profile', p.data, PROFILE)
  if (!auth) return null
  const d = p.data
  const count = counted ? list.data?.length : page === 'stars' ? d?.stars : page === 'people' ? d?.followers : undefined
  const body: Record<string, () => React.ReactNode> = { repositories: () => <Repositories login={auth.login} />, stars: () => <Stars />, gists: () => <Gists />, projects: () => (route.path[2] ? <BoardPage key={route.path[2]} id={route.path[2]} /> : <Boards />),
    notifications: () => <Notifications />, pulls: () => <Work kind="pr" />, issues: () => <Work kind="issue" />, search: () => <Search />, packages: () => <Packages />, organizations: () => <Organizations />, people: () => <People /> }
  return (
    <Page title={nav.label} icon={nav.icon} count={count || undefined}
      actions={<><IconButton small label="Get the latest from GitHub" onClick={refreshAccount}><RefreshCw size={15} className={p.loading ? 'spin' : undefined} /></IconButton>
        <ButtonLink size="s" href={`https://${THERE[nav.path](auth.login)}`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>Open on GitHub</ButtonLink>
        {page === 'projects' && !route.path[2] && <Button size="s" variant="primary" icon={<Plus size={13} />} aria-label="New board" onClick={newBoard}>New<span className="hide-narrow">&nbsp;board</span></Button>}</>}>
      <div key={page} className="stack">
        {body[page] ? body[page]()
          : p.error && !d ? <Problem error={p.error} retry={p.reload} />
          : page === 'settings' ? <AccountSettings profile={d ?? { ...seen, login: auth.login }} ghost={!d} /> : <Overview profile={d ?? seen} login={auth.login} ghost={!d} />}
      </div>
    </Page>
  )
}

function Overview({ profile: p, login, ghost }: { profile: account.Profile; login: string; ghost: boolean }) {
  return (
    <div className="acc-overview">
      <Ghost on={ghost}><ProfileCard profile={p} /></Ghost>
      <div className="acc-main">
        <Ghost on={ghost}>{p.pins.length > 0 && <section className="section"><div className="section-head"><h2>Pinned</h2></div><div className="acc-pins">{p.pins.map(x => <PinCard key={x.url} pin={x} />)}</div></section>}</Ghost>
        <HeatmapCard login={login} />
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
