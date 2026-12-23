import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpCircle, Bot, Download, ExternalLink, File, FilePlus2, FileText, FolderKanban, GitBranch, GitMerge, GitPullRequest, GraduationCap, LayoutGrid, List, MoreHorizontal, Pencil, Plug, Plus, Trash2, Unplug } from 'lucide-react'
import { base64ToBytes, github, splitRepo } from '../../core/github/client'
import { asText, type Copy } from '../../core/skills/copies'
import { useWhen } from '../../core/skills/layout'
import type { Library, Skill } from '../../core/skills/library'
import type { Pull } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { Page, ProjectMark, Section } from '../../app/Shell'
import { STAND_IN } from '../../app/samples'
import { act, projectHref, repoAct, useBusy } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { downloadFiles } from '../../app/downloads'
import { day, fileSize, plural } from '../../app/format'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, ButtonLink, Dropdown, EmptyState, Ghost, IconButton, Menu, Pill, useGhosted, type Tone } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { DataTable, type TableColumn, type TableFilter } from '../../ui/DataTable'
import { highlightIn } from '../../core/docs/highlight'
import type { TreeItem } from '../../core/github/reads'
import { CodeLines, FileTree } from '../github/Code'
import { mergePull } from '../github/GitHubDetail'
import { addToProject, connectSkills, editSkillFile, newSkill } from './forms'
import { agentPrompt, copiesOf, readAgain, reload, SAMPLE, skillPath, useBranches, useSkills, type ProjectCopies, type SkillPull } from './shared'

type Data = ReturnType<typeof useSkills>
const web = (repo: string) => `https://github.com/${repo}`

export function Skills() {
  const { path: [, owner, repo, name] } = useRoute(), data = useSkills()
  return owner && repo && name ? <SkillPage key={`${owner}/${repo}/${name}`} repo={`${owner}/${repo}`} name={name} data={data} /> : <AllSkills data={data} />
}

/* ── All of them ── */

/** A skill as the list has it: what the search, the filters and the order go by. */
interface Entry { library: Library; skill: Skill; when: string; used: { project: Project; copy: Copy }[]; states: string[]; holds: string[] }
const SCRIPT = /\.(py|sh|bash|js|mjs|cjs|ts|rb|pl|ps1)$/i
const entryOf = (library: Library, skill: Skill, data: Pick<Data, 'copies' | 'projects' | 'pull'>): Entry => {
  const used = copiesOf(data.copies, library.repo, skill.name), others = skill.files.filter(f => f.path !== 'SKILL.md')
  const states = [...new Set(used.map(u => u.copy.state as string))]
  if (data.projects.some(p => data.pull(p, skill.name))) states.push('asked')
  const holds = [others.some(f => f.mode === '100755' || SCRIPT.test(f.path)) && 'scripts', others.some(f => /\.md$/i.test(f.path)) && 'docs', !others.length && 'alone'].filter(x => x !== false)
  return { library, skill, when: useWhen(skill.description).replace(/\\\|/g, '|'), used, states: states.length ? states : ['none'], holds }
}
const COLUMNS: TableColumn<Entry>[] = [
  { id: 'name', header: 'Name', hideable: false, cell: e => <a className="skill-link" href={href(skillPath(e.library.repo, e.skill.name))}>{e.skill.name}</a>, sortValue: e => e.skill.name },
  { id: 'about', header: 'When to use it', cell: e => <span className="skill-cell" title={e.when}>{e.when}</span>, searchValue: e => e.skill.description },
  { id: 'repo', header: 'Repo', cell: e => e.library.repo, sortValue: e => e.library.repo, searchValue: e => e.library.repo },
  { id: 'projects', header: 'Projects', cell: e => <span className="skill-facts"><Standing entry={e} /></span>, sortValue: e => e.used.length, searchValue: e => e.used.map(u => u.project.name).join(' ') },
  { id: 'files', header: 'Files', align: 'end', cell: e => e.skill.files.length, sortValue: e => e.skill.files.length },
]
const STATES = [{ value: 'none', label: 'Not in a project' }, { value: 'current', label: 'Up to date' }, { value: 'behind', label: 'Behind' }, { value: 'edited', label: 'Edited in a project' }, { value: 'asked', label: 'PR open' }]
const HOLDS = [{ value: 'scripts', label: 'Scripts' }, { value: 'docs', label: 'More documents' }, { value: 'alone', label: 'Only SKILL.md' }]
const NONE: Library[] = []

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
          A skill is a folder with a SKILL.md that teaches an agent one kind of task. Connect the GitHub repo you keep yours in, then add them to any project.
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

/** A pull request DevFlow opened for a project's skills, waiting to be merged. */
function WaitingPull({ project, pull }: { project: Project; pull: SkillPull }) {
  const ready = pull.canPush && !pull.draft && pull.mergeable !== false
  return (
    <div className="notice skill-behind"><GitPullRequest size={16} /><span><strong>{project.name}</strong>: “{pull.title}” {ready ? 'waits to be merged.' : pull.mergeable === false ? 'has conflicts.' : 'is open.'}</span>
      <ButtonLink size="s" variant="ghost" href={href(`${projectHref(project)}?pr=${pull.number}`)}>See changes</ButtonLink>
      {ready && <Button small icon={<GitMerge size={13} />} onClick={() => mergePull(project, pull, readAgain)}>Merge…</Button>}</div>
  )
}

function BehindNotice({ behind }: { behind: ProjectCopies[] }) {
  const [busy, run] = useBusy(), n = behind.reduce((k, b) => k + b.copies.length, 0)
  const where = behind.map(b => b.project.name).join(', ')
  return (
    <div className="notice skill-behind"><ArrowUpCircle size={16} /><span>{plural(n, 'copy', 'copies')} in {behind.length > 3 ? plural(behind.length, 'project') : where} {n === 1 ? 'is' : 'are'} behind.</span>
      <Button small loading={busy} onClick={() => run(async () => {
        for (const b of behind) await repoAct('skill.update', { projectId: b.project.id, skills: b.copies.map(c => c.skill) })
        readAgain()
      })}>{behind.length === 1 ? 'Open a pull request' : `Open ${behind.length} pull requests`}</Button></div>
  )
}

/** Which branch the skills come from: here, for agents, and for what the copies in projects are compared with. */
function BranchPick({ library: { repo, branch, defaultBranch } }: { library: Library }) {
  const branches = useBranches(repo), all = [...new Set([...(defaultBranch ? [defaultBranch] : []), branch, ...(branches ?? [])])]
  return (
    <Dropdown<string> size="s" className="skill-branch" label={`Branch of ${repo}`} icon={<GitBranch size={14} />} value={branch} searchable={all.length > 8} searchPlaceholder="Find a branch…"
      options={all.map(b => ({ value: b, label: b, description: b === defaultBranch ? 'Default branch' : undefined }))}
      onChange={b => { if (b && b !== branch) void act('skills.connect', { repo, branch: b === defaultBranch ? null : b }) }} />
  )
}

const disconnect = (repo: string) => act('skills.disconnect', { repo })
function RepoError({ repo, error, branch }: { repo: string; error: string; branch?: string | null }) {
  return <div className="notice amber"><div><strong>{repo}</strong> couldn’t be read. {error}
    <div className="notice-actions"><Button small onClick={readAgain}>Try again</Button>{branch && <Button small onClick={() => act('skills.connect', { repo, branch: null })}>Use the default branch</Button>}<Button small variant="ghost" onClick={() => disconnect(repo)}>Disconnect</Button></div></div></div>
}

/** Each skill in a folder of its name, ready to put where an agent looks for skills. */
const saveSkills = (library: Library, skills: Skill[]) => downloadFiles(skills.length === 1 ? skills[0].name : library.repo.split('/')[1], () => skills.flatMap(s => s.files.map(f => ({
  path: `${s.name}/${f.path}`, size: f.size ?? 0, read: async () => base64ToBytes(await (await github()).getBlob(splitRepo(library.repo), f.sha, true)),
}))), { zip: true })

/** Skills of one repo or of several. */
const saveEntries = async (some: Entry[]) => {
  let ok = true
  for (const library of new Set(some.map(e => e.library))) ok = await saveSkills(library, some.filter(e => e.library === library).map(e => e.skill)) && ok
  return ok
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

/** Where a skill is used, and what wants a look there. */
function Standing({ entry: { states, used } }: { entry: Entry }) {
  const n = (state: string) => used.filter(u => u.copy.state === state).length
  return <>
    {states.includes('asked') && <Pill tone="blue">PR open</Pill>}
    {n('behind') > 0 && <Pill tone="amber">{n('behind')} behind</Pill>}
    {n('edited') > 0 && <Pill tone="violet">{n('edited')} edited</Pill>}
    {used.length > 0 && <span className="skill-fact" title={used.map(u => u.project.name).join(', ')}><FolderKanban size={13} aria-hidden="true" />{used.length === 1 ? used[0].project.name : plural(used.length, 'project')}</span>}
  </>
}
const Files = ({ skill }: { skill: Skill }) => <span className="skill-fact"><File size={13} aria-hidden="true" />{plural(skill.files.length, 'file')}</span>

function SkillRow({ entry, tick }: { entry: Entry; tick?: React.ReactNode }) {
  const { library, skill, when } = entry
  return (
    <div className="row skill-row">
      <a className="row-open" href={href(skillPath(library.repo, skill.name))} aria-label={skill.name} />
      {tick}
      <span className="skill-mark"><GraduationCap size={17} aria-hidden="true" /></span>
      <div className="skill-main"><strong>{skill.name}</strong><p>{when}</p></div>
      <div className="skill-facts"><Standing entry={entry} /><Files skill={skill} /></div>
    </div>
  )
}

function SkillCard({ entry, tick }: { entry: Entry; tick?: React.ReactNode }) {
  const { library, skill, when } = entry
  return (
    <article className="item-card skill-card">
      <header>{tick}<span className="skill-mark"><GraduationCap size={17} aria-hidden="true" /></span><h3><a className="stretched" href={href(skillPath(library.repo, skill.name))}>{skill.name}</a></h3></header>
      <p>{when}</p>
      <footer className="skill-facts"><Files skill={skill} /><Standing entry={entry} /></footer>
    </article>
  )
}

/* ── One of them ── */

function SkillPage({ repo, name, data }: { repo: string; name: string; data: Data }) {
  const { shelf, projects, copies } = data
  const library = shelf?.libraries.find(l => l.repo.toLowerCase() === repo.toLowerCase()), skill = library?.skills.find(s => s.name === name)
  const crumbs = [{ label: 'Skills', href: href('skills') }]
  const failed = data.error ?? shelf?.errors.find(e => e.repo.toLowerCase() === repo.toLowerCase())?.error
  if ((shelf || failed) && !skill) return (
    <Page title={name} crumbs={crumbs} views={library && <BranchPick library={library} />}>{failed ? <RepoError repo={repo} error={failed} branch={data.repos?.find(r => r.fullName.toLowerCase() === repo.toLowerCase())?.branch} />
      : <EmptyState art="missing" title="This skill isn’t here" actions={<ButtonLink href={href('skills')}>All skills</ButtonLink>}>{library ? `${library.repo} has no skill called ${name} on the branch ${library.branch}. It may be on another branch, or have been renamed or deleted.` : `${repo} isn’t connected.`}</EmptyState>}</Page>
  )
  const copyPrompt = () => navigator.clipboard.writeText(agentPrompt(library!.repo, name)).then(() => useUi.getState().toast({ text: 'Copied. Paste it into an agent in the project’s folder.' }))
  return (
    <Page title={name} crumbs={crumbs} views={library && <BranchPick library={library} />} actions={<>
      <Button icon={<Bot size={14} />} disabled={!skill} onClick={copyPrompt}>Copy prompt for an agent</Button>
      <Button variant="primary" icon={<Plus size={14} />} disabled={!skill} onClick={() => addToProject(library!, skill!, projects, copies, data.pull)}>Add to project</Button>
    </>}>
      <Ghost on={!skill}><Detail library={library ?? SAMPLE} skill={skill ?? SAMPLE.skills[0]} data={data} /></Ghost>
    </Page>
  )
}

/** The skill's files with the folders they are in, which GitHub leaves out of a skill's own list. */
const treeOf = ({ files }: Skill): TreeItem[] => {
  const folders = new Set(files.flatMap(f => f.path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))))
  return [...[...folders].map(path => ({ path, type: 'tree' as const, sha: '', size: null })), ...files.map(f => ({ path: f.path, type: 'blob' as const, sha: f.sha, size: f.size ?? null }))]
}

function Detail({ library, skill, data }: { library: Library; skill: Skill; data: Data }) {
  const wanted = useRoute().params.get('file'), path = skill.files.some(f => f.path === wanted) ? wanted! : 'SKILL.md'
  const tree = useMemo(() => treeOf(skill), [skill])
  const used = copiesOf(data.copies, library.repo, skill.name), unread = data.copies?.filter(c => c.error) ?? []
  const asked = data.projects.filter(p => !used.some(u => u.project.id === p.id)).flatMap(project => { const pull = data.pull(project, skill.name); return pull ? [{ project, pull }] : [] })
  return (
    <div className="skill-page">
      <aside className="skill-side">
        <Section title="In projects" count={data.copies ? used.length + asked.length : undefined}>
          <Ghost quiet on={!data.copies && data.projects.length > 0}>
            {used.length + asked.length > 0 || !data.copies ? <div className="skill-uses">
              {used.map(u => <Use key={u.project.id} project={u.project} skill={skill.name} copy={u.copy} pull={data.pull(u.project, skill.name)} />)}
              {asked.map(a => <Use key={a.project.id} project={a.project} skill={skill.name} pull={a.pull} />)}
              {!used.length && !asked.length && <Use project={STAND_IN.project[0]} skill={skill.name} copy={STAND_IN_COPY} />}
            </div> : <p className="faint">Not in any project yet. A copy shows here once it is on the project’s default branch.</p>}
          </Ghost>
          {unread.length > 0 && <p className="faint" title={unread.map(u => `${u.project.name}: ${u.error}`).join('\n')}>{plural(unread.length, 'project')} couldn’t be read: {unread.map(u => u.project.name).join(', ')}.</p>}
        </Section>
        <Section title="Files" count={skill.files.length} actions={<span className="skill-tools">
          <IconButton small label="Download the skill" onClick={() => void saveSkills(library, [skill])}><Download size={14} /></IconButton>
          <IconButton small label="Open the folder on GitHub" onClick={() => window.open(`${web(library.repo)}/tree/${encodeURIComponent(library.branch)}/${skill.dir}`, '_blank', 'noopener')}><ExternalLink size={14} /></IconButton>
          {library.canPush && <IconButton small label="New file" onClick={() => editSkillFile(library, skill, null)}><FilePlus2 size={14} /></IconButton>}</span>}>
          <FileTree unfolded repo={library.repo} items={tree} path={path} onOpen={p => setParam('file', p === 'SKILL.md' ? null : p)} />
        </Section>
      </aside>
      <FileCard library={library} skill={skill} path={path} />
    </div>
  )
}

const LOOK: Record<Copy['state'], { tone: Tone; label: string }> = { current: { tone: 'green', label: 'Up to date' }, behind: { tone: 'amber', label: 'Behind' }, edited: { tone: 'violet', label: 'Edited' }, gone: { tone: undefined, label: 'No source' } }
const STAND_IN_COPY: Copy = { skill: 'one', repo: 'someone/skills', commit: '0'.repeat(40), copied: '2026-01-01', state: 'current', edited: [] }

/** One project with the skill, or about to get it: how its copy stands, and the one thing there is to do about it. */
function Use({ project, skill, copy, pull }: { project: Project; skill: string; copy?: Copy; pull?: SkillPull }) {
  const [busy, run] = useBusy(), look = copy && LOOK[copy.state]
  const update = () => run(async () => { await repoAct('skill.update', { projectId: project.id, skills: [skill] }); readAgain() })
  const remove = () => confirmAction(`Remove ${skill} from ${project.name}?`, `Opens a pull request in ${project.repo} that takes it out. The skill itself stays in ${copy!.repo}.`, 'Open a pull request', async () => {
    await repoAct('skill.remove', { projectId: project.id, skills: [skill] }); readAgain()
  })
  return (
    <article className="card skill-use">
      <header>
        <ProjectMark project={project} />
        <div><a href={href(projectHref(project))}>{project.name}</a>{copy && <span title={`Commit ${copy.commit}`}>Copied {day(copy.copied)} · <code>{copy.commit.slice(0, 7)}</code></span>}{!copy && <span>Not there yet</span>}</div>
        {look ? <Pill tone={look.tone}>{look.label}</Pill> : <Pill tone="blue">PR open</Pill>}
      </header>
      {pull ? <PullStep project={project} pull={pull} />
        : copy?.state === 'behind' ? <footer><p>The skill has changed since.</p><Button small variant="primary" loading={busy} onClick={update}>Update</Button></footer>
          : copy?.state === 'edited' ? <p className="skill-note">Changed in this project, so an update leaves it alone: {copy.edited.join(', ')}</p>
            : copy?.reason && <p className="skill-note">{copy.reason}</p>}
      {copy && !pull && copy.state !== 'edited' && <button type="button" className="link-btn skill-remove" onClick={remove}>Remove from project</button>}
    </article>
  )
}

/** What merging it does, in words: people know the skill, not the pull request. */
const doesOf = (pull: Pull) => (/^Update/i.test(pull.title) ? 'Merge it to bring the copy up to date.' : /^Remove/i.test(pull.title) ? 'Merge it to take the skill out.' : 'Merge it to add the skill.')
function PullStep({ project, pull }: { project: Project; pull: SkillPull }) {
  const stop = pull.draft ? 'It is a draft.' : pull.mergeable === false ? `It conflicts with ${pull.base}.` : !pull.canPush ? 'Someone who can write to the repo has to merge it.' : null
  const warn = pull.checks === 'failing' ? 'Its checks fail.' : pull.checks === 'running' ? 'Its checks are still running.' : null
  return (
    <div className="skill-pull">
      <p><GitPullRequest size={14} aria-hidden="true" /><span><a href={href(`${projectHref(project)}?pr=${pull.number}`)}>Pull request #{pull.number}</a> is open. {stop ?? doesOf(pull)}{!stop && warn && <strong> {warn}</strong>}</span></p>
      <div className="button-row">
        <ButtonLink size="s" href={href(`${projectHref(project)}?pr=${pull.number}`)}>See changes</ButtonLink>
        {!stop && <Button small variant="primary" icon={<GitMerge size={13} />} onClick={() => mergePull(project, pull, readAgain)}>Merge…</Button>}
      </div>
    </div>
  )
}

const LOREM = '# A skill\n\nWhat it is for, in a sentence or two that go on for about this long, so that it is clear.\n\n## Steps\n\n1. The first thing to do\n2. The second thing to do, which takes a few more words\n3. The third\n\n## Check\n\nHow to tell that it is done.'
/** The front matter shows as the description over the text; the rest is what an agent reads. */
const bodyOf = (text: string) => text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')

/** What an agent decides by: what the skill does, and when to take it. */
function About({ text }: { text: string }) {
  const at = text.search(/\bUse (?:when|whenever|this|for|before|after)\b/), [what, when] = at > 0 ? [text.slice(0, at), text.slice(at)] : [text, '']
  return <dl className="skill-about"><div><dt>What it does</dt><dd>{what.trim()}</dd></div>{when && <div><dt>When to use it</dt><dd>{when}</dd></div>}</dl>
}

function FileCard({ library, skill, path }: { library: Library; skill: Skill; path: string }) {
  const file = skill.files.find(f => f.path === path)!, ghosted = useGhosted(), key = `${library.repo}:${file.sha}`
  const [got, setGot] = useState<{ key: string; text?: string | null; error?: string } | null>(null), [n, setN] = useState(0)
  useEffect(() => {
    if (ghosted) return
    let live = true
    github().then(gh => gh.getBlob(splitRepo(library.repo), file.sha, true)).then(data => { if (live) setGot({ key, text: asText(data) }) }, e => { if (live) setGot({ key, error: (e as Error).message }) })
    return () => { live = false }
  }, [key, ghosted, n])
  const now = got?.key === key ? got : null, md = /\.md$/i.test(path), text = now?.text
  const words = useRef<HTMLDivElement>(null)
  // The text is set as HTML, so its code is coloured and its tables get a box to scroll in once it is there.
  useEffect(() => {
    if (!words.current || text == null) return
    void highlightIn(words.current).catch(() => {})
    for (const t of words.current.querySelectorAll('table')) if (!t.parentElement!.matches('.skill-table')) { const box = document.createElement('div'); box.className = 'skill-table'; box.tabIndex = 0; t.replaceWith(box); box.append(t) }
  })
  const remove = () => confirmAction(`Delete ${path}?`, `It is deleted from ${library.repo} with a commit to ${library.branch}. Its history stays.`, 'Delete file', async () => {
    if (await repoAct('skill.edit', { repo: library.repo, skill: skill.name, message: `delete ${path} of the ${skill.name} skill`, files: [{ path, content: null, was: file.sha }] })) { setParam('file', null); readAgain() }
  })
  /** A link to another file of the skill opens it here; it has no address of its own in DevFlow. */
  const follow = (e: React.MouseEvent) => {
    const link = (e.target as Element).closest('a')?.getAttribute('href')
    if (!link || /^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(link)) return
    e.preventDefault()
    const at = new URL(link, `https://x/${path}`).pathname.slice(1), to = skill.files.find(f => f.path === decodeURIComponent(at))
    if (to) setParam('file', to.path === 'SKILL.md' ? null : to.path)
    else useUi.getState().toast({ text: `${link} isn’t a file of this skill.` })
  }
  return (
    <section className="card gh-file-card skill-file">
      <header className="gh-file-head"><FileText size={14} /><span className="gh-file-name">{path}</span><span className="faint">{fileSize(file.size)}{file.mode === '100755' && ' · can be run'}</span><span className="page-spacer" />
        {library.canPush && typeof text === 'string' && <Button small variant="ghost" icon={<Pencil size={13} />} onClick={() => editSkillFile(library, skill, { path, sha: file.sha, text })}>Edit</Button>}
        {library.canPush && path !== 'SKILL.md' && <IconButton small label="Delete the file" onClick={remove}><Trash2 size={14} /></IconButton>}
      </header>
      {path === 'SKILL.md' && <About text={skill.description} />}
      {now?.error ? <p className="gh-binary muted">{now.error} <button type="button" className="link-btn" onClick={() => { setGot(null); setN(x => x + 1) }}>Try again</button></p>
        : <Ghost quiet on={!now}>{text === null ? <p className="gh-binary muted">Not a text file. <a href={`${web(library.repo)}/blob/${encodeURIComponent(library.branch)}/${skill.dir ? `${skill.dir}/` : ''}${path}`} target="_blank" rel="noreferrer">Open it on GitHub</a></p>
          : md || text === undefined ? <div ref={words} className="hl" onClickCapture={follow}><Markdown soft className="skill-text" source={text === undefined ? LOREM : bodyOf(text)} /></div> : <CodeLines text={text} path={path} />}</Ghost>}
    </section>
  )
}
