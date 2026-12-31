import { ArrowLeftRight, Download, ExternalLink, FolderTree, GitBranch, GitCommitHorizontal, GitPullRequest, Pencil, Rocket, ShieldCheck, Tag, Trash2 } from 'lucide-react'
import { type Compare, commit as readCommit, compare as readCompare, readKey, releaseByTag, type ReleaseDetail as Release } from '@devflow/core/github/reads'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { ago, plural } from '@devflow/kit/data/format'
import { repoAct, useRecord, useSnapshot } from '@devflow/kit/data/hooks'
import { confirmAction, openForm } from '@devflow/kit/forms/FormDialog'
import { setParam, setParams } from '@devflow/kit/routing/router'
import { Button, ButtonLink, EmptyState, Ghost, IconButton, Pill, WindowPanel, Paged } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { BranchPicker } from './BranchPicker'
import { Diff } from '@devflow/kit/code/Diff'
import { Author, CommitLine } from './rows'
import { ChecksMark, DiffCount } from '@devflow/kit/code/marks'
import { newPull } from './NewPull'
import { COMMIT, COMPARE, RELEASE } from './samples'
import { useRead } from './useRead'

/* The windows for a commit, a comparison of two branches, and a release: each opens from its address. */

const useRepo = (projectId: string) => {
  const project = useRecord('project', projectId)
  const snap = useSnapshot(project?.repo)
  return { project, snap }
}
const Problem = ({ error, retry }: { error: string; retry: () => void }) =>
  <p className="notice amber"><span>{error}</span> <button type="button" className="link-btn" onClick={retry}>Try again</button></p>
const blobUrl = (snap: RepoSnapshot, ref: string) => (f: { filename: string }) => `${snap.url}/blob/${encodeURIComponent(ref)}/${f.filename.split('/').map(encodeURIComponent).join('/')}`

/** One commit: its message, author, parents and checks, and every change it made. */
export function CommitDetail({ projectId, sha }: { projectId: string; sha: string }) {
  const { project, snap } = useRepo(projectId)
  const c = useRead(project?.repo ? readKey(project.repo, 'commit', sha) : null, () => readCommit(project!.repo!, sha))
  const short = sha.slice(0, 7)
  const header = <span className="detail-crumb"><GitCommitHorizontal size={15} /><span className="key">{short}</span>{c.data && <span className="faint">{c.data.author} · {ago(c.data.date)}</span>}</span>
  const waiting = !project || !snap || !c.data, data = waiting ? COMMIT : c.data!
  const [title, ...rest] = data.message.split('\n')
  const checks = snap?.details?.commits[sha]?.checks
  return (
    <WindowPanel label="Commit details" name={waiting ? short : `${short} ${title}`} header={header} width={880}>
      {c.error ? <Problem error={c.error} retry={c.reload} /> : <Ghost on={waiting}>
        <h2 className="detail-title">{title}</h2>
        {rest.join('\n').trim() && <pre className="gh-message">{rest.join('\n').trim()}</pre>}
        <div className="gh-commit-facts">
          <span className="gh-who"><Author commit={data} />{data.author ?? 'Someone'} committed {ago(data.date)}</span>
          {data.verified && <Pill tone="green"><ShieldCheck size={12} />Verified</Pill>}
          {checks && <ChecksMark checks={checks} />}
          <DiffCount additions={data.additions} deletions={data.deletions} />
          {data.parents.length > 0 && <span className="faint">{data.parents.length > 1 ? 'Parents' : 'Parent'} {data.parents.map(p => <button key={p} type="button" className="link-btn key" onClick={() => setParam('commit', p)}>{p.slice(0, 7)}</button>)}</span>}
        </div>
        <div className="button-row">
          <ButtonLink size="s" href={data.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
          <Button small icon={<FolderTree size={13} />} onClick={() => setParams({ commit: null, show: 'code', ref: sha, path: null })}>Browse files</Button>
          {snap?.canPush && project && <Button small icon={<GitBranch size={13} />} onClick={() => newBranch(project, snap, { sha })}>Branch from here</Button>}
          {snap?.canPush && project && <Button small icon={<Tag size={13} />} onClick={() => newTag(project, { sha })}>Tag</Button>}
        </div>
        <Diff files={data.files} fileUrl={snap ? blobUrl(snap, sha) : undefined} />
      </Ghost>}
    </WindowPanel>
  )
}

/** Two branches side by side: what one has that the other doesn't, and a pull request from it. */
export function CompareDetail({ projectId, spec }: { projectId: string; spec: string }) {
  const { project, snap } = useRepo(projectId)
  const [base, head] = spec.includes('...') ? spec.split('...') : [snap?.defaultBranch ?? 'main', spec]
  const c = useRead(project?.repo && base && head ? readKey(project.repo, 'compare', base, head, snap?.at) : null, () => readCompare(project!.repo!, base, head))
  const header = <span className="detail-crumb"><ArrowLeftRight size={15} /><span className="mono fade-end">{head} → {base}</span></span>
  if (!project || !snap) return <WindowPanel label="Compare" header={header}><Ghost><Compared data={COMPARE} base={base} head={head} /></Ghost></WindowPanel>
  const pull = snap.pulls.find(p => p.state === 'open' && p.head === head && p.base === base)
  const go = (b: string, h: string) => setParam('compare', `${b}...${h}`)
  const data = c.data
  return (
    <WindowPanel label="Compare branches" name={`${base}…${head}`} header={header} width={880}>
      <div className="gh-compare-pick">
        <BranchPicker snap={snap} label="Base" value={base} onChange={b => go(b, head)} />
        <IconButton small label="Swap the branches" onClick={() => go(head, base)}><ArrowLeftRight size={14} /></IconButton>
        <BranchPicker snap={snap} label="Compare" value={head} onChange={h => go(base, h)} />
        <div className="gh-compare-go">{pull ? <Button small icon={<GitPullRequest size={13} />} onClick={() => setParam('pr', String(pull.number))}>Pull request #{pull.number}</Button>
          : snap.canPush && data && data.ahead > 0 && <Button small variant="primary" icon={<GitPullRequest size={13} />} onClick={() => newPull(project, snap, { base, head, commits: data.commits })}>Open a pull request</Button>}</div>
      </div>
      {c.error ? <Problem error={c.error} retry={c.reload} /> : <Ghost on={!data}><Compared data={data ?? COMPARE} base={base} head={head} fileUrl={blobUrl(snap, head)} /></Ghost>}
    </WindowPanel>
  )
}

/** What one branch has that the other doesn't. */
function Compared({ data, base, head, fileUrl }: { data: Compare; base: string; head: string; fileUrl?: (f: { filename: string }) => string }) {
  return (
    <>
      <p className="muted">{data.status === 'identical' ? `${head} and ${base} are the same.`
        : `${head} is ${[data.ahead && `${plural(data.ahead, 'commit')} ahead of`, data.behind && `${plural(data.behind, 'commit')} behind`].filter(Boolean).join(' and ')} ${base}.`}</p>
      {data.commits.length > 0 && <section className="section">
        <div className="section-head"><h2>Commits <span className="count">{data.commits.length}</span></h2></div>
        <Paged items={data.commits} size={10} noun={['commit', 'commits']}>{page => <div className="rows">{page.map(x => <CommitLine key={x.sha} commit={x} />)}</div>}</Paged>
      </section>}
      <Diff files={data.files} fileUrl={fileUrl} />
    </>
  )
}

/** A release: its notes, its files, and editing, publishing or deleting it. */
export function ReleaseDetail({ projectId, tag }: { projectId: string; tag: string }) {
  const { project, snap } = useRepo(projectId)
  const r = useRead(project?.repo ? readKey(project.repo, 'release', tag, snap?.at) : null, () => releaseByTag(project!.repo!, tag))
  const header = <span className="detail-crumb"><Tag size={15} /><span className="key">{tag}</span></span>
  const waiting = !project || !snap || r.loading, rel = waiting ? RELEASE : r.data
  return (
    <WindowPanel label="Release details" name={(!waiting && rel?.name) || tag} header={header} width={760}>
      {r.error ? <Problem error={r.error} retry={r.reload} /> : <Ghost on={waiting}>{
        !rel ? <EmptyState art="repo" title="No release on this tag">There is a tag {tag}, but no release for it yet.{snap?.canPush && project && <Button small icon={<Rocket size={13} />} onClick={() => newRelease(project, snap, { tag })}>Publish a release</Button>}</EmptyState> : <>
          <h2 className="detail-title">{rel.name}</h2>
          <p className="gh-commit-facts">
            {rel.draft ? <Pill outline>Draft</Pill> : rel.prerelease ? <Pill tone="amber">Pre-release</Pill> : <Pill tone="green">Release</Pill>}
            <span className="faint">{rel.author && `${rel.author} · `}{ago(rel.at)} · from {rel.target}</span>
          </p>
          <div className="button-row">
            <ButtonLink size="s" href={rel.url} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>GitHub</ButtonLink>
            {snap?.canPush && project && rel.draft && <Button small variant="primary" icon={<Rocket size={13} />} onClick={() => repoAct('release.edit', { projectId, id: rel.id, name: rel.name, draft: false })}>Publish</Button>}
            {snap?.canPush && project && <Button small icon={<Pencil size={13} />} onClick={() => editRelease(project, rel)}>Edit</Button>}
            {snap?.canPush && project && <Button small icon={<Trash2 size={13} />} onClick={() => confirmAction(`Delete release ${rel.name}?`, 'The tag stays.', 'Delete release', async () => { if (await repoAct('release.delete', { projectId, id: rel.id, name: rel.name })) setParam('release', null) })}>Delete</Button>}
          </div>
          {rel.body ? <Markdown source={rel.body} /> : <p className="faint">No notes.</p>}
          {rel.assets.length > 0 && <section className="section"><div className="section-head"><h2>Files <span className="count">{rel.assets.length}</span></h2></div>
            <ul className="gh-assets">{rel.assets.map(a => <li key={a.id}><a href={a.url} target="_blank" rel="noreferrer"><Download size={13} />{a.name}</a><span className="faint">{(a.size / 1024 / 1024).toFixed(1)} MB · {plural(a.downloads, 'download')}</span></li>)}</ul></section>}
        </>}</Ghost>}
    </WindowPanel>
  )
}

/* ── Small forms used from several places ── */

export const newBranch = (project: Project, snap: RepoSnapshot, at: { from?: string; sha?: string } = {}) => openForm({
  title: 'New branch', description: at.sha ? `From commit ${at.sha.slice(0, 7)}.` : `On ${project.repo}.`, submitLabel: 'Create branch',
  fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'feature/short-name' },
    ...(at.sha ? [] : [{ key: 'from', label: 'From', type: 'select' as const, required: true, initial: at.from ?? snap.defaultBranch ?? '', options: snap.branches.map(b => ({ value: b.name, label: b.name, icon: <GitBranch size={14} /> })) }])],
  onSubmit: async v => { if (!(await repoAct('branch.create', { projectId: project.id, name: v.name, ...(at.sha ? { sha: at.sha } : { from: v.from }) }))) return 'GitHub didn’t accept it.' },
})

export const newTag = (project: Project, at: { from?: string; sha?: string }) => openForm({
  title: 'New tag', description: at.sha ? `On commit ${at.sha.slice(0, 7)}.` : `On the latest commit of ${at.from}.`, submitLabel: 'Create tag',
  fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'v1.2.0' }],
  onSubmit: async v => { if (!(await repoAct('tag.create', { projectId: project.id, name: v.name, ...at }))) return 'GitHub didn’t accept it.' },
})

export const newRelease = (project: Project, snap: RepoSnapshot, at: { tag?: string } = {}) => openForm({
  title: 'New release', description: `Creates a tag on ${project.repo}.`, submitLabel: 'Publish release', icon: <Rocket size={16} />,
  fields: [
    { key: 'tag', label: 'Tag', required: true, half: true, initial: at.tag ?? '', placeholder: 'v1.2.0' },
    { key: 'target', label: 'From', type: 'select', required: true, half: true, initial: snap.defaultBranch ?? '', options: snap.branches.map(b => ({ value: b.name, label: b.name, icon: <GitBranch size={14} /> })) },
    { key: 'name', label: 'Title', placeholder: 'Same as the tag' },
    { key: 'body', label: 'Notes', type: 'textarea', hint: 'Or let GitHub write them, below.' },
    { key: 'notes', label: 'Let GitHub write the notes', type: 'checkbox', initial: 'true' },
    { key: 'prerelease', label: 'Pre-release', type: 'checkbox', half: true },
    { key: 'draft', label: 'Save as a draft', type: 'checkbox', half: true },
  ],
  onSubmit: async v => {
    const r = await repoAct('release.create', { projectId: project.id, tag: v.tag, target: v.target, name: v.name || undefined, body: v.body || undefined, notes: v.notes === 'true' && !v.body, prerelease: v.prerelease === 'true', draft: v.draft === 'true' })
    if (!r) return 'GitHub didn’t accept it.'
    setParam('release', v.tag)
  },
})

export const editRelease = (project: Project, rel: Release) => openForm({
  title: `Edit ${rel.name}`, submitLabel: 'Save', icon: <Pencil size={16} />,
  fields: [
    { key: 'name', label: 'Title', initial: rel.name },
    { key: 'body', label: 'Notes', type: 'textarea', initial: rel.body },
    { key: 'prerelease', label: 'Pre-release', type: 'checkbox', half: true, initial: rel.prerelease ? 'true' : '' },
    { key: 'draft', label: 'Draft', type: 'checkbox', half: true, initial: rel.draft ? 'true' : '' },
  ],
  onSubmit: async v => { if (!(await repoAct('release.edit', { projectId: project.id, id: rel.id, name: v.name, body: v.body, prerelease: v.prerelease === 'true', draft: v.draft === 'true' }))) return 'GitHub didn’t accept it.' },
})
