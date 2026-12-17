import React, { useMemo, useState } from 'react'
import { Archive, BookMarked, Building2, Code2, ExternalLink, FolderKanban, GitFork, Lock, MoreHorizontal, Package as PackageIcon, Pencil, Plus, Settings2, SquareKanban, Star, StarOff, Trash2, UserMinus, UserPlus } from 'lucide-react'
import * as account from '../../core/github/account'
import { GITHUB_CLIENT_ID } from '../../core/github/config'
import { ago, plural, useAuth } from '../../app/format'
import { projectHref } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { navigate, setParam, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Avatar, Button, EmptyState, IconButton, Menu, Pill, Segmented, Skeleton, type MenuItem, type TableColumn, type TableFilter } from '../../ui'
import { newProjectFrom } from '../projects/NewProject'
import { GhList } from '../github/lists'
import { ScopeNotice } from '../github/ScopeNotice'
import { usePages } from '../github/useRead'
import { followSomeone, newRepo, openGist, repoSettings } from './forms'
import { accountAct, Language, Problem, useAccount, useAccountKey, useProjectOf } from './shared'

const visit = (url: string) => { window.open(url, '_blank', 'noopener') }
const date = (at: string) => (at ? new Date(at) : null)
const choices = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b)).map(v => ({ value: v, label: v }))

/** A row of any of these lists: a glyph, a title over a line about it, facts and a menu at the end. */
function Row({ icon, title, about, label, onOpen, children }: { icon: React.ReactNode; title: React.ReactNode; about?: React.ReactNode; label: string; onOpen: () => void; children?: React.ReactNode }) {
  return (
    <div className="row gh-row acc-row">
      <button type="button" className="row-open" aria-label={label} onClick={onOpen} />
      {icon}
      <div className="gh-main"><span className="row-title">{title}</span>{about && <span className="faint acc-about">{about}</span>}</div>
      <div className="row-meta">{children}</div>
    </div>
  )
}
const More = <T extends string>({ of, items, onPick }: { of: string; items: (MenuItem<T> | 'divider')[]; onPick: (v: T) => void }) =>
  <Menu<T> label={`More for ${of}`} placement="bottom-end" onPick={onPick} items={items} trigger={p => <IconButton small label={`More for ${of}`} {...p}><MoreHorizontal size={16} /></IconButton>} />

/* ── Repositories and stars ── */

const repoColumns: TableColumn<account.Repo>[] = [
  { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: r => r.name.toLowerCase(), searchValue: r => `${r.fullName} ${r.description} ${r.topics.join(' ')}`, cell: r => r.fullName },
  { id: 'stars', header: 'Stars', sortValue: r => r.stars, searchValue: () => '', cell: r => r.stars },
  { id: 'updated', header: 'Last pushed', sortValue: r => date(r.updatedAt), searchValue: () => '', cell: r => ago(r.updatedAt) },
]
const repoFilters = (list: account.Repo[], login?: string): TableFilter<account.Repo>[] => [
  { id: 'kind', label: 'Type', options: [...(login ? [{ value: 'private', label: 'Private' }, { value: 'public', label: 'Public' }] : []), { value: 'source', label: 'Not forks' }, { value: 'fork', label: 'Forks' }, { value: 'archived', label: 'Archived' }],
    value: r => [r.private ? 'private' : 'public', r.fork ? 'fork' : 'source', ...(r.archived ? ['archived'] : [])] },
  { id: 'language', label: 'Language', options: choices(list.map(r => r.language)), value: r => r.language },
  ...(login ? [{ id: 'owner', label: 'Owner', options: choices(list.map(r => r.owner)), value: (r: account.Repo) => r.owner }] : []),
]

function RepoRow({ repo: r, login, starred }: { repo: account.Repo; login?: string; starred?: boolean }) {
  const project = useProjectOf()(r.fullName)
  const open = () => (project ? navigate(projectHref(project, 'github')) : visit(r.url))
  type Pick = 'open' | 'project' | 'settings' | 'star' | 'unstar'
  const pick = (v: Pick) => {
    if (v === 'open') visit(r.url)
    else if (v === 'project') newProjectFrom(r.fullName)
    else if (v === 'settings') void repoSettings(r.fullName)
    else void accountAct('account.star', { repo: r.fullName, on: v === 'star' })
  }
  return (
    <Row icon={r.fork ? <GitFork size={16} className="gh" /> : <BookMarked size={16} className="gh" />} label={project ? `Open ${r.name} in DevFlow` : `Open ${r.fullName} on GitHub`} onOpen={open}
      title={<>{login && r.owner.toLowerCase() === login.toLowerCase() ? r.name : r.fullName}{r.private && <Pill outline><Lock size={11} />Private</Pill>}{r.archived && <Pill tone="amber"><Archive size={11} />Archived</Pill>}{project && <Pill tone="accent">{project.name}</Pill>}</>} about={r.description}>
      {r.language && <Language name={r.language} />}
      {r.stars > 0 && <span className="link-mark"><Star size={13} aria-hidden="true" />{r.stars.toLocaleString()}<span className="visually-hidden"> stars</span></span>}
      {r.updatedAt && <span className="acc-when">{ago(r.updatedAt)}</span>}
      <More<Pick> of={r.fullName} onPick={pick} items={[
        { value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> },
        ...(project ? [] : [{ value: 'project' as const, label: 'Make a DevFlow project…', icon: <FolderKanban size={14} /> }]),
        ...(r.admin ? [{ value: 'settings' as const, label: 'Settings…', icon: <Settings2 size={14} /> }] : []),
        starred ? { value: 'unstar', label: 'Unstar', icon: <StarOff size={14} /> } : { value: 'star', label: 'Star', icon: <Star size={14} /> },
      ]} />
    </Row>
  )
}

export function Repositories({ login }: { login: string }) {
  const r = useAccount('repos', () => account.repos())
  const filters = useMemo(() => repoFilters(r.data ?? [], login), [r.data, login])
  const create = <Button small icon={<Plus size={14} />} onClick={newRepo}>New repository</Button>
  if (r.error && !r.data) return <Problem error={r.error} retry={r.reload} />
  if (!r.data) return <Skeleton rows={8} />
  if (!r.data.length) return <EmptyState art="repo" title="No repositories yet" actions={create}>Yours, and those you were invited to, show up here.</EmptyState>
  return <GhList id="repos" projectId="account" noun={['repository', 'repositories']} items={r.data} columns={repoColumns} filters={filters} rowId={x => x.fullName} open={x => visit(x.url)} actions={create}
    icon={() => ({ icon: <BookMarked size={18} /> })} row={x => <RepoRow key={x.fullName} repo={x} login={login} />} />
}

export function Stars() {
  const p = usePages(useAccountKey('stars'), page => account.stars(page))
  const filters = useMemo(() => repoFilters(p.items), [p.items])
  if (p.error && !p.items.length) return <Problem error={p.error} retry={p.retry} />
  if (!p.loaded) return <Skeleton rows={8} />
  if (!p.items.length) return <EmptyState art="repo" title="No stars yet">Star a repository to find it again here.</EmptyState>
  return <GhList id="stars" projectId="account" noun={['starred repository', 'starred repositories']} items={p.items} columns={repoColumns} filters={filters} rowId={x => x.fullName} open={x => visit(x.url)}
    more={p.more ? { load: p.error ? p.retry : p.loadMore, loading: p.busy, failed: !!p.error } : null} icon={() => ({ icon: <Star size={18} /> })} row={x => <RepoRow key={x.fullName} repo={x} starred />} />
}

/* ── Gists ── */

export function Gists() {
  const r = useAccount('gists', () => account.gists())
  const create = <Button small icon={<Plus size={14} />} onClick={() => openGist()}>New gist</Button>
  const columns = useMemo<TableColumn<account.Gist>[]>(() => [
    { id: 'title', header: 'Title', hideable: false, card: 'title', sortValue: g => account.gistTitle(g).toLowerCase(), searchValue: g => `${g.description} ${g.files.map(f => f.name).join(' ')}`, cell: g => account.gistTitle(g) },
    { id: 'updated', header: 'Updated', sortValue: g => date(g.updatedAt), searchValue: () => '', cell: g => ago(g.updatedAt) },
  ], [])
  const filters = useMemo<TableFilter<account.Gist>[]>(() => [
    { id: 'kind', label: 'Type', options: [{ value: 'public', label: 'Public' }, { value: 'secret', label: 'Secret' }], value: g => (g.public ? 'public' : 'secret') },
    { id: 'language', label: 'Language', options: choices((r.data ?? []).flatMap(g => g.files.map(f => f.language))), value: g => g.files.map(f => f.language).filter((l): l is string => !!l) },
  ], [r.data])
  const edit = async (g: account.Gist) => {
    const say = (text: string) => useUi.getState().toast({ text, tone: 'error' })
    try {
      const full = await account.gist(g.id)
      // Saving a file GitHub cut short would lose the rest of it.
      if (full.files.some(f => f.content === null)) return say('A file in this gist is too big to edit here. Open it on GitHub.')
      openGist(full)
    } catch (e) { say((e as Error).message) }
  }
  type Pick = 'edit' | 'open' | 'delete'
  const pick = (g: account.Gist) => (v: Pick) => {
    if (v === 'open') visit(g.url)
    else if (v === 'edit') void edit(g)
    else confirmAction(`Delete “${account.gistTitle(g)}”?`, 'It goes for good, with its history and comments.', 'Delete gist', () => accountAct('account.gist.delete', { id: g.id }))
  }
  return <>
    <ScopeNotice scope="gist" />
    {r.error && !r.data ? <Problem error={r.error} retry={r.reload} /> : !r.data ? <Skeleton rows={6} />
      : !r.data.length ? <EmptyState art="snippets" title="No gists yet" actions={create}>A gist is a file or two to share by link.</EmptyState>
      : <GhList id="gists" projectId="account" noun={['gist', 'gists']} items={r.data} columns={columns} filters={filters} rowId={g => g.id} open={g => void edit(g)} actions={create} icon={() => ({ icon: <Code2 size={18} /> })}
        row={g => (
          <Row key={g.id} icon={<Code2 size={16} className="gh" />} label={`Edit ${account.gistTitle(g)}`} onOpen={() => void edit(g)} title={<>{account.gistTitle(g)}{!g.public && <Pill outline><Lock size={11} />Secret</Pill>}</>}
            about={g.files.length > 3 ? `${g.files.slice(0, 3).map(f => f.name).join(', ')} and ${g.files.length - 3} more` : g.files.map(f => f.name).join(', ')}>
            {g.files[0]?.language && <Language name={g.files[0].language} />}
            <span className="acc-when">{ago(g.updatedAt)}</span>
            <More<Pick> of={account.gistTitle(g)} onPick={pick(g)} items={[{ value: 'edit', label: 'Edit…', icon: <Pencil size={14} /> }, { value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, 'divider', { value: 'delete', label: 'Delete…', icon: <Trash2 size={14} />, danger: true }]} />
          </Row>
        )} />}
  </>
}

/* ── Short lists ── */

function Short<T>({ read, rows, none }: { read: { data?: T[]; error?: string; reload: () => void }; rows: (items: T[]) => React.ReactNode; none: React.ReactNode }) {
  if (read.error && !read.data) return <Problem error={read.error} retry={read.reload} />
  if (!read.data) return <Skeleton rows={4} />
  return read.data.length ? <div className="rows">{rows(read.data)}</div> : <>{none}</>
}

export function Boards() {
  const r = useAccount('boards', () => account.boards())
  return <>
    <ScopeNotice scope="project" />
    <Short read={r} none={<EmptyState art="timeline" title="No GitHub Projects">Boards you make on GitHub show up here.</EmptyState>} rows={list => list.map(b => (
      <Row key={b.url} icon={<SquareKanban size={16} className="gh" />} label={`Open ${b.title} on GitHub`} onOpen={() => visit(b.url)} title={<>{b.title}{b.private && <Pill outline><Lock size={11} />Private</Pill>}{b.closed && <Pill>Closed</Pill>}</>} about={b.about}>
        <span>{plural(b.items, 'item')}</span><span className="acc-when">{ago(b.updatedAt)}</span>
      </Row>))} />
  </>
}

export function Packages() {
  const r = useAccount('packages', () => account.packages())
  return <>
    <ScopeNotice scope="read:packages" />
    <Short read={r} none={<EmptyState art="docs" title="No packages">Container images and npm, Maven, NuGet or Ruby packages you publish to GitHub show up here.</EmptyState>} rows={list => list.map(p => (
      <Row key={p.id} icon={<PackageIcon size={16} className="gh" />} label={`Open ${p.name} on GitHub`} onOpen={() => visit(p.url)} title={<>{p.name}{p.private && <Pill outline><Lock size={11} />Private</Pill>}</>} about={p.repo}>
        <span>{p.type}</span><span>{plural(p.versions, 'version')}</span><span className="acc-when">{ago(p.updatedAt)}</span>
      </Row>))} />
  </>
}

export function Organizations() {
  const auth = useAuth()
  const r = useAccount('orgs', () => account.orgs())
  return <>
    <ScopeNotice scope="read:org" />
    <Short read={r} none={<EmptyState art="projects" title={`GitHub shows DevFlow no organizations for @${auth?.login ?? ''}`} />} rows={list => list.map(o => (
      <Row key={o.login} icon={o.avatar ? <Avatar login={o.login} url={o.avatar} /> : <Building2 size={16} className="gh" />} label={`Open ${o.login} on GitHub`} onOpen={() => visit(o.url)} title={<>{o.login}{!o.member && <Pill outline>Repos only</Pill>}</>} about={o.description}>
        {o.repos > 0 && <span>{plural(o.repos, 'repository', 'repositories')}</span>}
      </Row>))} />
    {r.data && auth?.method === 'oauth' && <p className="acc-note">Is one missing? GitHub hides an organization until it approves DevFlow. <a href={`https://github.com/settings/connections/applications/${GITHUB_CLIENT_ID}`} target="_blank" rel="noreferrer">Ask for it or approve it on GitHub</a>, then refresh this page.</p>}
  </>
}

export function People() {
  const which = useRoute().params.get('show') === 'following' ? 'following' : 'followers'
  const followers = useAccount('followers', () => account.followers()), following = useAccount('following', () => account.following())
  const r = which === 'followers' ? followers : following
  const followed = new Set(following.data?.map(p => p.login))
  const [busy, setBusy] = useState<string | null>(null)
  const follow = async (login: string, on: boolean) => { setBusy(login); await accountAct('account.follow', { login, on }); setBusy(null) }
  return <>
    <ScopeNotice scope="user" />
    <div className="toolbar">
      <Segmented size="s" label="Show" value={which} onChange={v => setParam('show', v === 'followers' ? null : v)} options={[
        { value: 'followers', label: <>Followers{followers.data && <span className="tab-count">{followers.data.length}</span>}</> }, { value: 'following', label: <>Following{following.data && <span className="tab-count">{following.data.length}</span>}</> }]} />
      <span className="page-spacer" /><Button small icon={<UserPlus size={14} />} onClick={followSomeone}>Follow someone</Button>
    </div>
    <Short read={r} none={<EmptyState art="projects" title={which === 'followers' ? 'No followers yet' : 'You follow nobody yet'} />} rows={list => list.map(p => (
      <Row key={p.login} icon={<Avatar login={p.login} url={p.avatar} />} label={`Open ${p.login} on GitHub`} onOpen={() => visit(p.url)} title={p.login}>
        {following.data && (followed.has(p.login) ? <Button small variant="quiet" icon={<UserMinus size={13} />} loading={busy === p.login} onClick={() => follow(p.login, false)}>Unfollow</Button>
          : <Button small icon={<UserPlus size={13} />} loading={busy === p.login} onClick={() => follow(p.login, true)}>Follow back</Button>)}
      </Row>))} />
  </>
}
