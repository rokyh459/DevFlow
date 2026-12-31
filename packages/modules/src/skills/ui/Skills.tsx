import React, { useMemo } from 'react'
import { Download, ExternalLink, GraduationCap, LayoutGrid, List, MoreHorizontal, Plug, Plus, Unplug } from 'lucide-react'
import type { Library } from '@devflow/core/skills/library'
import { Page } from '@devflow/kit/layout/Page'
import { Section } from '@devflow/kit/layout/Section'
import { plural } from '@devflow/kit/data/format'
import { href, navigate, useRoute } from '@devflow/kit/routing/router'
import { Button, EmptyState, IconButton, Menu } from '@devflow/ui'
import { DataTable, type TableFilter } from '@devflow/ui/DataTable'
import { connectSkills, newSkill } from './forms'
import { reload, SAMPLE, skillPath, useSkills } from './shared'
import { SkillPage } from './list/SkillPage'
import { type Data, NONE, entryOf, type Entry, STATES, HOLDS, COLUMNS, saveEntries, web, saveSkills } from './list/entries'
import { BehindNotice, WaitingPull, RepoError, BranchPick, disconnect, Standing, Files } from './list/RepoState'

export function Skills() {
  const { path: [, owner, repo, name] } = useRoute(), data = useSkills()
  return owner && repo && name ? <SkillPage key={`${owner}/${repo}/${name}`} repo={`${owner}/${repo}`} name={name} data={data} /> : <AllSkills data={data} />
}

function AllSkills({ data }: { data: Data }) {
  const { repos, shelf, error, copies, projects, busy, pull } = data
  const libraries = shelf?.libraries ?? NONE, none = repos?.length === 0, mine = libraries.filter(l => l.canPush)
  const connect = () => connectSkills(repos?.map(r => r.fullName.toLowerCase()) ?? [])
  const ids = projects.map(p => p.id).join()
  const entries = useMemo(() => (shelf ? libraries : [SAMPLE]).flatMap(l => l.skills.map(s => entryOf(l, s, { copies, projects, pull }))), [shelf, copies, ids, pull])
  const filters = useMemo(() => {
    const used = projects.filter(p => entries.some(e => e.used.some(u => u.project.id === p.id)))
    const all: TableFilter<Entry>[] = [{ id: 'status', label: 'Status', options: STATES, value: e => e.states }, { id: 'holds', label: 'Has', options: HOLDS, value: e => e.holds }]
    if (used.length) all.unshift({ id: 'project', label: 'Project', options: used.map(p => ({ value: p.id, label: p.name })), value: e => e.used.map(u => u.project.id) })
    if (libraries.length > 1) all.unshift({ id: 'repo', label: 'Repo', options: libraries.map(l => ({ value: l.repo, label: l.repo })), value: e => e.library.repo })
    return all
  }, [entries, ids])
  /** Each repo with its skills; one without any still shows, unless something is being looked for. */
  const groups = (Item: typeof SkillRow, className: string) => (rows: Entry[], { narrowed, tick }: { narrowed: boolean; tick: (e: Entry) => React.ReactNode }) => (
    <div className="skill-repos">{(shelf ? libraries : [SAMPLE]).map(l => ({ l, rows: rows.filter(e => e.library === l) })).filter(g => g.rows.length || !narrowed).map(g => (
      <RepoSkills key={g.l.repo} library={g.l} count={g.rows.length}>{g.rows.length > 0 && <div className={className}>{g.rows.map(e => <Item key={e.skill.name} entry={e} tick={tick(e)} />)}</div>}</RepoSkills>
    ))}</div>
  )
  const behind = (copies ?? []).map(c => ({ ...c, copies: c.copies.filter(x => x.state === 'behind' && !pull(c.project, x.skill)) })).filter(c => c.copies.length)
  const failed = shelf?.errors ?? []
  return (
    <Page title="Skills" icon={GraduationCap} count={none || !shelf ? undefined : entries.length} actions={<>
      {mine.length > 0 && <Button icon={<Plus size={14} />} onClick={() => newSkill(mine)}>New skill</Button>}
      {!none && <Button variant="primary" icon={<Plug size={14} />} onClick={connect}>Connect repo</Button>}
    </>}>
      {behind.length > 0 && <BehindNotice behind={behind} />}
      {projects.flatMap(p => data.pullsOf(p).map(pull => <WaitingPull key={`${p.id}:${pull.number}`} project={p} pull={pull} />))}
      {failed.map(e => <RepoError key={e.repo} repo={e.repo} error={e.error} branch={repos?.find(r => r.fullName === e.repo)?.branch} />)}
      {none ? (
        <EmptyState art="skills" title="Connect your skills repo" actions={<Button variant="primary" onClick={connect}>Connect repo</Button>}>
          Connect the GitHub repo you keep skills in, then add them to projects.
        </EmptyState>
      ) : shelf && !entries.length ? libraries.map(l => <RepoSkills key={l.repo} library={l} count={0} />)
        : <DataTable label="Skills" noun={['skill', 'skills']} data={entries} columns={COLUMNS} getRowId={e => `${e.library.repo}:${e.skill.name}`} filters={filters}
          searchPlaceholder="Find a skill…" loading={!shelf && !error} error={shelf ? null : error} onReload={() => void reload(projects.filter(p => data.pullsOf(p).length))} reloading={busy && !!shelf} persistKey="skills" savable
          cards={false} bulkActions={() => [{ id: 'download', label: 'Download', icon: <Download size={15} />, run: async (some, clear) => { if (await saveEntries(some)) clear() } }]} onRowOpen={e => navigate(skillPath(e.library.repo, e.skill.name))} defaultView="list" views={[
            { id: 'list', label: 'List', icon: <List size={14} />, render: groups(SkillRow, 'rows') },
            { id: 'grid', label: 'Cards', icon: <LayoutGrid size={14} />, render: groups(SkillCard, 'skill-grid') },
          ]} />}
    </Page>
  )
}

function RepoSkills({ library, count, children }: { library: Library; count: number; children?: React.ReactNode }) {
  return (
    <Section title={<span className="skill-repo">{library.repo}</span>} count={count} actions={<><BranchPick library={library} />
      <Menu label={`Actions for ${library.repo}`} placement="bottom-end" onPick={(v: string) => (v === 'open' ? window.open(web(library.repo), '_blank', 'noopener') : v === 'new' ? newSkill([library]) : v === 'download' ? void saveSkills(library, library.skills) : void disconnect(library.repo))}
        items={[...(library.canPush ? [{ value: 'new', label: 'New skill here', icon: <Plus size={14} /> }] : []), { value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, ...(library.skills.length ? [{ value: 'download', label: 'Download the skills', icon: <Download size={14} /> }] : []), 'divider', { value: 'off', label: 'Disconnect', icon: <Unplug size={14} />, danger: true }]}
        trigger={p => <IconButton small label={`Actions for ${library.repo}`} {...p}><MoreHorizontal size={15} /></IconButton>} /></>}>
      {children || <p className="faint">No skills here yet.{library.canPush && <> <button type="button" className="link-btn" onClick={() => newSkill([library])}>Create the first one</button></>}</p>}
      {library.problems.length > 0 && <details className="skill-problems"><summary>{plural(library.problems.length, 'SKILL.md', 'SKILL.md files')} can’t be used</summary>
        <ul>{library.problems.map(p => <li key={p.path}><a href={`${web(library.repo)}/blob/${encodeURIComponent(library.branch)}/${p.path}`} target="_blank" rel="noreferrer">{p.path}</a> {p.reason}</li>)}</ul></details>}
    </Section>
  )
}

function SkillRow({ entry, tick }: { entry: Entry; tick?: React.ReactNode }) {
  const { library, skill, when } = entry
  return (
    <div className="row skill-row">
      <a className="row-open" href={href(skillPath(library.repo, skill.name))} aria-label={skill.name} />
      {tick}
      <span className="key-icon skill-mark"><GraduationCap size={17} aria-hidden="true" /></span>
      <div className="skill-main"><strong>{skill.name}</strong><p>{when}</p></div>
      <div className="skill-facts"><Standing entry={entry} /><Files skill={skill} /></div>
    </div>
  )
}

function SkillCard({ entry, tick }: { entry: Entry; tick?: React.ReactNode }) {
  const { library, skill, when } = entry
  return (
    <article className="item-card skill-card">
      <header>{tick}<span className="key-icon skill-mark"><GraduationCap size={17} aria-hidden="true" /></span><h3><a className="stretched" href={href(skillPath(library.repo, skill.name))}>{skill.name}</a></h3></header>
      <p>{when}</p>
      <footer className="skill-facts"><Files skill={skill} /><Standing entry={entry} /></footer>
    </article>
  )
}
