import { isOn } from '@devflow/core/modules/flags'
import { useEffect, useState } from 'react'
import { BookMarked, ExternalLink, FileCode2, FolderKanban, GitFork, Lock, Star, UserPlus } from 'lucide-react'
import * as work from '@devflow/core/github/work'
import { ago } from '@devflow/kit/data/format'
import { setParam, setParams, useRoute } from '@devflow/kit/routing/router'
import { Avatar, Button, EmptyState, Ghost, Pill, SearchField, Segmented } from '@devflow/ui'
import { newProject } from '@devflow/kit/forms/create'
import { usePages } from '../useRead'
import { forkRepo } from './forms'
import { WorkRow } from './inbox'
import { More, Row, visit } from './lists'
import { FOUND } from './samples'
import { accountAct, Language, Problem, useAccountKey } from './shared'

const HINTS: Record<work.SearchKind, string> = {
  repos: 'Try language:go stars:>100', issues: 'Try repo:owner/name is:open label:bug', code: 'Try repo:owner/name and a function’s name', users: 'Try a login, a name, or location:lisbon',
}

/** All of GitHub, with its own search words. What is searched for is in the address, so Back and links work. */
export function Search() {
  const params = useRoute().params, q = params.get('q') ?? '', asked = params.get('kind') as work.SearchKind
  const kind = work.SEARCHES.includes(asked) ? asked : 'repos'
  const [text, setText] = useState(q)
  useEffect(() => setText(q), [q])
  const key = useAccountKey(`search-${kind}-${q}`)
  const p = usePages<work.SearchItems[work.SearchKind]>(q ? key : null, page => work.search(kind, q, page))
  const items = p.loaded ? p.items : FOUND[kind]
  return <>
    <form className="toolbar acc-search" role="search" onSubmit={e => { e.preventDefault(); setParams({ q: text.trim() || null }) }}>
      <SearchField aria-label="Search GitHub" value={text} onChange={setText} placeholder={HINTS[kind]} autoFocus={!q} />
      <Button small type="submit" variant="primary" disabled={!text.trim()}>Search</Button>
      <Segmented<work.SearchKind> size="s" label="What to search" value={kind} onChange={v => setParam('kind', v === 'repos' ? null : v)} options={[{ value: 'repos', label: 'Repositories' }, { value: 'issues', label: 'Issues and PRs' }, { value: 'code', label: 'Code' }, { value: 'users', label: 'People' }]} />
    </form>
    {!q ? <EmptyState art="search" title="Search all of GitHub"> {HINTS[kind]}.</EmptyState>
      : p.error && !p.items.length ? <Problem error={p.error} retry={p.retry} />
      : <Ghost key={`${kind}${q}`} on={!p.loaded}>{!items.length ? p.loaded && <EmptyState art="search" title={`Nothing found for “${q}”`}>{HINTS[kind]}.</EmptyState> : <>
        <div className="rows">{items.map(x => <Hit key={'number' in x ? `${x.repo}#${x.number}` : 'path' in x ? `${x.repo}/${x.path}` : 'login' in x ? x.login : x.repo} kind={kind} item={x} />)}</div>
        {p.error && <Problem error={p.error} retry={p.retry} />}
        {p.more && !p.error && <div className="acc-more"><Button small loading={p.busy} onClick={p.loadMore}>Show more</Button></div>}
      </>}</Ghost>}
  </>
}

function Hit({ kind, item }: { kind: work.SearchKind; item: work.SearchItems[work.SearchKind] }) {
  if (kind === 'issues') return <WorkRow item={item as work.WorkItem} />
  if (kind === 'users') {
    const u = item as work.FoundUser
    return (
      <Row icon={<Avatar login={u.login} url={u.avatar} />} label={`Open ${u.login} on GitHub`} onOpen={() => visit(u.url)} title={<>{u.login}{u.org && <Pill outline>Organization</Pill>}</>}>
        {!u.org && <Button small icon={<UserPlus size={13} />} onClick={() => void accountAct('account.follow', { login: u.login })}>Follow</Button>}
      </Row>
    )
  }
  if (kind === 'code') {
    const c = item as work.FoundCode
    return (
      <div className="acc-hit">
        <Row icon={<FileCode2 size={16} className="gh" />} label={`Open ${c.path} on GitHub`} onOpen={() => visit(c.url)} title={c.path} about={c.repo} />
        {c.lines.map((l, i) => <pre key={i} className="code">{l}</pre>)}
      </div>
    )
  }
  const r = item as work.FoundRepo
  return (
    <Row icon={<BookMarked size={16} className="gh" />} label={`Open ${r.repo} on GitHub`} onOpen={() => visit(r.url)} title={<>{r.repo}{r.private && <Pill outline><Lock size={11} />Private</Pill>}{r.archived && <Pill tone="amber">Archived</Pill>}</>} about={r.about}>
      {r.language && <Language name={r.language} />}
      {r.stars > 0 && <span className="link-mark"><Star size={13} aria-hidden="true" />{r.stars.toLocaleString()}<span className="visually-hidden"> stars</span></span>}
      {r.updatedAt && <span className="acc-when">{ago(r.updatedAt)}</span>}
      <More<'open' | 'star' | 'fork' | 'project'> of={r.repo} onPick={v => { if (v === 'open') visit(r.url); else if (v === 'star') void accountAct('account.star', { repo: r.repo }); else if (v === 'fork') forkRepo(r.repo); else newProject(r.repo) }} items={[
        { value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, ...(isOn('projects') ? [{ value: 'project', label: 'Make a DevFlow project…', icon: <FolderKanban size={14} /> } as const] : []), { value: 'star', label: 'Star', icon: <Star size={14} /> }, { value: 'fork', label: 'Fork…', icon: <GitFork size={14} /> }]} />
    </Row>
  )
}
