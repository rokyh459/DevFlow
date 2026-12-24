import React, { Suspense, useEffect, useState } from 'react'
import { Code2, Copy, ExternalLink, FolderOpen, FolderSync, GitBranch, GitCommitHorizontal, Github, MoreHorizontal, RefreshCw, SquareTerminal, TriangleAlert, Unplug } from 'lucide-react'
import { folderName, local, otherRepo, unlinkFolder, type FolderStatus, type LocalApps, type LocalGit, type Worktree } from '../../core/local/client'
import { sameRepo } from '../../core/github/names'
import type { Project } from '../../core/model/schemas'
import { ago, plural } from '../../app/format'
import { act } from '../../app/hooks'
import { setParams, useRoute } from '../../app/router'
import { Section } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Button, Card, EmptyState, Ghost, IconButton, Menu, SearchField, Segmented, type MenuEntry } from '../../ui'
import { HelperSetup } from '../databases/Databases'
import { useHelper, useLoad } from '../databases/shared'
import { Diff } from '../github/Diff'
import { ListItem } from '../home/cards'
import { chosenApp, failed, openIn } from './actions'
import { Branch } from './Branch'
import { Env } from './Env'
import { openFolderPicker } from './FolderPicker'
import { Services } from './Services'
import { Part, useFolder } from './shared'
import './local.css'

const MapPage = React.lazy(() => import('./map/MapPage').then(m => ({ default: m.MapPage })))

/** A project's Folder tab: its folder on this computer, and what git says of it when git knows it. */
export function ProjectFolder({ project }: { project: Project }) {
  const { helper, check } = useHelper(), folder = useFolder(project.id)
  if (helper.state !== 'ready' && helper.state !== 'checking') return <HelperSetup helper={helper} check={check} />
  if (folder === undefined) return <Ghost><Standing project={project} folder="/home/you/project" status={SAMPLE} /></Ghost>
  if (!folder) return <EmptyState art="link" title="Link this project’s folder" actions={<Button variant="primary" icon={<FolderOpen size={14} />} onClick={() => openFolderPicker(project)}>Choose folder</Button>}>
    See what has changed in it, open it in your editor, and start a task’s branch from here. It works without a GitHub repo, and the link stays on this computer.
  </EmptyState>
  return <Linked key={folder} project={project} folder={folder} />
}

const SAMPLE: FolderStatus = { folder: '', git: { root: '', branch: 'main', head: '0', upstream: null, ahead: 0, behind: 0, remote: null, github: null, hasRemote: false, defaultBranch: null, files: [], moreFiles: 0, unpushed: [], moreUnpushed: false, worktrees: [] } }

type View = 'changes' | 'services' | 'env' | 'map'
const VIEWS: View[] = ['changes', 'services', 'env', 'map']
/** Fewer than this are seen at once. */
const MANY = 10
/** A number on a view's button, with the words it stands for. Nothing for none. */
const Count = ({ n, says, tone }: { n: number; says: string; tone?: 'green' | 'amber' }) => (n ? <span className="tab-count" data-tone={tone} title={`${n} ${says}`}>{n}<span className="sr-only"> {says}</span></span> : null)

function Linked({ project, folder }: { project: Project; folder: string }) {
  const asked = useRoute().params.get('view')
  const { data, error, loading, reload } = useLoad(`folder:${folder}`, () => local.status(folder))
  // It changes outside of DevFlow: read again when the person comes back from their editor.
  useEffect(() => { addEventListener('focus', reload); return () => removeEventListener('focus', reload) }, [reload])
  const scripts = useLoad(`folder-scripts:${folder}`, () => local.scripts(folder)), compose = useLoad(`folder-compose:${folder}`, () => local.containers(folder)), env = useLoad(`folder-env:${folder}`, () => local.env(folder))
  const [find, setFind] = useState(''), [row, setRow] = useState<HTMLElement | null>(null)
  if (error) return <EmptyState art="missing" title="This folder can’t be read" actions={<><Button variant="primary" icon={<FolderSync size={14} />} onClick={() => openFolderPicker(project, null)}>Choose folder</Button><Button icon={<RefreshCw size={14} />} loading={loading} onClick={reload}>Try again</Button></>}>{error.message}</EmptyState>
  // Without git there are no changes to begin with.
  const first: View = data && !data.git ? 'services' : 'changes', view = VIEWS.find(v => v === asked) ?? first
  if (!data) return <Ghost><Standing project={project} folder={folder} status={SAMPLE} /></Ghost>
  const running = (scripts.data ?? []).filter(s => s.run?.running).length + (compose.data?.services ?? []).filter(s => s.running).length, missing = (env.data?.places ?? []).reduce((n, p) => n + p.missing.length, 0)
  return (
    <div className="stack folder-page">
      <Standing project={project} folder={folder} status={data} reload={reload} loading={loading} />
      <div className="folder-views">
        <Segmented<View> label="View" value={view} onChange={v => setParams({ view: v === first ? null : v, see: null, file: null, dir: null, affects: null, with: null })} options={[
          { value: 'changes', label: <>Changes<Count n={data.git ? data.git.files.length + data.git.moreFiles : 0} says="not committed" /></> },
          { value: 'services', label: <>Services<Count n={running} says="running" tone="green" /></> },
          { value: 'env', label: <>.env<Count n={missing} says="missing" tone="amber" /></> },
          { value: 'map', label: 'Map' }]} />
        {view === 'services' && (scripts.data?.length ?? 0) > MANY && <SearchField size="s" value={find} onChange={setFind} placeholder="Find a script" aria-label="Find a script" />}
        {view === 'map' && <div ref={setRow} className="map-top" />}
      </div>
      {view === 'services' ? <Services folder={folder} scripts={scripts} compose={compose} find={find} clear={() => setFind('')} /> : view === 'env' ? <Env {...env} /> : view === 'map' ? <Suspense fallback={null}><MapPage key={folder} folder={folder} git={data.git} row={row} /></Suspense>
        : data.git ? <Git git={data.git} folder={folder} /> : <p className="notice"><GitBranch size={15} /><span>Git doesn’t follow this folder, so there are no branches or changes to show.</span></p>}
    </div>
  )
}

/** Only what waits. */
const summary = (g: LocalGit) => [g.files.length + g.moreFiles ? `${plural(g.files.length + g.moreFiles, 'file')} changed` : null,
  g.unpushed.length ? `${g.moreUnpushed ? '100+ commits' : plural(g.unpushed.length, 'commit')} not pushed` : null, g.behind ? `${g.behind} behind ${g.upstream}` : null].filter(Boolean).join(' · ') || 'Nothing changed'

/** The repo the folder is from, when that is another one than the project's. A repo that was renamed is the same one. */
function useOtherRepo(repo: string | null, git: LocalGit | null) {
  const [other, setOther] = useState<string | null>(null), from = otherRepo(repo, git) ? git!.github! : null
  useEffect(() => {
    let live = true
    setOther(null)
    if (repo && from) void sameRepo(repo, from).then(same => { if (live && !same) setOther(from) })
    return () => { live = false }
  }, [repo, from])
  return other
}

function Standing({ project, folder, status, reload, loading }: { project: Project; folder: string; status: FolderStatus; reload?: () => void; loading?: boolean }) {
  const [apps, setApps] = useState<LocalApps>(), git = status.git, other = useOtherRepo(project.repo, git)
  useEffect(() => { if (reload) void local.apps().then(setApps, () => {}) }, [!!reload])
  const editor = apps && (apps.editors.find(a => a.id === chosenApp('editor')) ?? apps.editors[0])
  const inside = (kind: 'editor' | 'terminal'): MenuEntry<string>[] => (apps?.[kind === 'editor' ? 'editors' : 'terminals'] ?? []).map(a => ({ value: `${kind}:${a.id}`, label: a.name, checked: a.id === chosenApp(kind) }))
  const pick = (v: string) => {
    const [kind, app] = v.split(':')
    if (kind === 'editor' || kind === 'terminal') void openIn(folder, kind, { app })
    else if (v === 'copy') void navigator.clipboard.writeText(folder).then(() => useUi.getState().toast({ text: 'Copied the path' }))
    else if (v === 'change') openFolderPicker(project, folder)
    else if (v === 'unlink') void unlinkFolder(project.id).then(() => useUi.getState().toast({ text: `Unlinked ${folderName(folder)}. Nothing in it changed.` }), failed)
  }
  return (
    <Card className="folder-card">
      <div className="folder-head">
        <span className="home-sign" aria-hidden="true"><FolderOpen size={18} /></span>
        <div className="folder-what">
          <h2 title={folder}>{folderName(folder)}</h2>
          {git ? <p className="folder-git"><Branch folder={folder} git={git} reload={reload} /><span>{git.head ? summary(git) : 'No commits yet'}</span></p>
            : <p className="folder-path mono faint">{folder}</p>}
        </div>
        <div className="folder-actions">
          {!project.repo && git?.github && <Button icon={<Github size={14} />} title={`Connect the project to ${git.github}`} onClick={() => void act('project.update', { id: project.id, repo: git.github })}>Connect repo</Button>}
          {apps && !apps.editors.length ? null : <Button variant="primary" icon={<Code2 size={14} />} disabled={!apps} onClick={() => void openIn(folder, 'editor')}>{editor ? `Open in ${editor.name}` : 'Open in editor'}</Button>}
          {apps && !apps.terminals.length ? null : <Button icon={<SquareTerminal size={14} />} disabled={!apps} onClick={() => void openIn(folder, 'terminal')}>Terminal</Button>}
        </div>
        <div className="folder-tools">
          <IconButton label="Read the folder again" disabled={!reload} onClick={() => reload?.()}><RefreshCw size={15} className={loading ? 'spin' : ''} /></IconButton>
          <Menu label="Folder actions" placement="bottom-end" onPick={pick} items={[
            ...(inside('editor').length > 1 ? [{ value: 'editors', label: 'Editor', icon: <Code2 size={14} />, items: inside('editor') }] : []),
            ...(inside('terminal').length > 1 ? [{ value: 'terminals', label: 'Terminal', icon: <SquareTerminal size={14} />, items: inside('terminal') }] : []),
            { value: 'copy', label: 'Copy the path', hint: folder, icon: <Copy size={14} /> }, { value: 'change', label: 'Choose another folder…', icon: <FolderSync size={14} /> },
            'divider', { value: 'unlink', label: 'Unlink the folder', icon: <Unplug size={14} /> }]}
            trigger={p => <IconButton label="Folder actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
        </div>
      </div>
      {other && <p className="folder-other"><TriangleAlert size={14} aria-hidden="true" /><span>This folder is from <strong>{other}</strong>, not <strong>{project.repo}</strong>.</span></p>}
    </Card>
  )
}

function Git({ git, folder }: { git: LocalGit; folder: string }) {
  const others = git.worktrees.filter(w => !w.gone && w.path !== git.root)
  if (!git.files.length && !git.unpushed.length && !others.length) return <EmptyState compact art="clear" title="Nothing waits here">{git.hasRemote ? 'Everything is committed and pushed.' : 'Everything is committed.'}</EmptyState>
  return (
    <>
      {git.files.length > 0 && <Changes folder={folder} stamp={git} alone={!git.unpushed.length && !others.length} />}
      {git.unpushed.length > 0 && <Section title="Not pushed" count={git.moreUnpushed ? '100+' : git.unpushed.length}>
        <Card className="home-list"><div className="rows">{git.unpushed.map(c => <ListItem key={c.sha} sign={<GitCommitHorizontal size={16} />} title={c.subject || 'No message'} sub={`${c.author} · ${ago(c.at)}`} end={<span className="mono faint">{c.sha.slice(0, 7)}</span>} />)}</div></Card>
      </Section>}
      {others.length > 0 && <Section title="Worktrees" count={others.length}>
        <Card className="home-list"><div className="rows">{others.map(w => <Tree key={w.path} tree={w} folder={folder} />)}</div></Card>
      </Section>}
    </>
  )
}

const Tree = ({ tree: w, folder }: { tree: Worktree; folder: string }) => (
  <ListItem sign={<GitBranch size={16} />} title={w.branch ?? w.head?.slice(0, 7) ?? 'No branch'} sub={<span title={w.path}>{folderName(w.path)}{w.main ? ' · the first one' : ''}</span>}
    end={<span className="folder-tree">
      <IconButton small label={`Open ${folderName(w.path)} in the editor`} onClick={() => void openIn(folder, 'editor', { at: w.path })}><ExternalLink size={14} /></IconButton>
      <IconButton small label={`Open ${folderName(w.path)} in a terminal`} onClick={() => void openIn(folder, 'terminal', { at: w.path })}><SquareTerminal size={14} /></IconButton>
    </span>} />
)

/** Read again whenever the state of the folder was. The old one stays until then. */
function Changes({ folder, stamp, alone }: { folder: string; stamp: LocalGit; alone: boolean }) {
  const { data, error, reload } = useLoad(`folder-diff:${folder}`, () => local.diff(folder))
  const [first] = useState(stamp)
  useEffect(() => { if (stamp !== first) reload() }, [stamp])
  return (
    <Part title="Not committed" count={stamp.files.length + stamp.moreFiles} alone={alone}>
      {error ? <EmptyState compact art="missing" title="The changes can’t be shown" actions={<Button size="s" onClick={reload}>Try again</Button>}>{error.message}</EmptyState>
        : !data ? <Ghost><Diff files={stamp.files.slice(0, 5).map(f => ({ filename: f.path, previous: null, status: 'modified', additions: 0, deletions: 0, patch: null }) as never)} /></Ghost>
        : <Diff key={data.files.map(f => f.filename).join('\n')} files={data.files} />}
      {!!data?.more && <p className="section-hint">{plural(data.more, 'more file')} changed. Open the folder in your editor to see all of them.</p>}
    </Part>
  )
}
