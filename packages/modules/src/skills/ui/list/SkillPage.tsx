import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Download, ExternalLink, FilePlus2, FileText, GitMerge, GitPullRequest, Pencil, Plus, Trash2 } from 'lucide-react'
import { github } from '@devflow/core/github/token'
import { splitRepo } from '@devflow/core/github/types'
import { asText, type Copy } from '@devflow/core/skills/copies'
import type { Library, Skill } from '@devflow/core/skills/library'
import type { Pull } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { Page } from '@devflow/kit/layout/Page'
import { ProjectMark } from '@devflow/kit/forms/options'
import { Section } from '@devflow/kit/layout/Section'
import { STAND_IN } from '@devflow/kit/data/samples'
import { projectHref, repoAct, useBusy } from '@devflow/kit/data/hooks'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { day, fileSize, plural } from '@devflow/kit/data/format'
import { href, setParam, useRoute } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { Button, ButtonLink, EmptyState, Ghost, IconButton, Pill, useGhosted, type Tone } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { highlightIn } from '@devflow/core/docs/highlight'
import type { TreeItem } from '@devflow/core/github/reads'
import { CodeLines } from '@devflow/kit/code/CodeLines'
import { FileTree } from '@devflow/kit/code/FileTree'
import { mergePull } from '@devflow/kit/code/merge'
import { addToProject, editSkillFile } from '../forms'
import { agentPrompt, copiesOf, readAgain, SAMPLE, type SkillPull } from '../shared'
import { type Data, saveSkills, web } from './entries'
import { BranchPick, RepoError } from './RepoState'

/* ── One of them ── */

export function SkillPage({ repo, name, data }: { repo: string; name: string; data: Data }) {
  const { shelf, projects, copies } = data
  const library = shelf?.libraries.find(l => l.repo.toLowerCase() === repo.toLowerCase()), skill = library?.skills.find(s => s.name === name)
  const crumbs = [{ label: 'Skills', href: href('skills') }]
  const failed = data.error ?? shelf?.errors.find(e => e.repo.toLowerCase() === repo.toLowerCase())?.error
  if ((shelf || failed) && !skill) return (
    <Page title={name} crumbs={crumbs} views={library && <BranchPick library={library} />}>{failed ? <RepoError repo={repo} error={failed} branch={data.repos?.find(r => r.fullName.toLowerCase() === repo.toLowerCase())?.branch} />
      : <EmptyState art="missing" title="This skill isn’t here" actions={<ButtonLink href={href('skills')}>All skills</ButtonLink>}>{library ? `No skill called ${name} on ${library.branch} in ${library.repo}.` : `${repo} isn’t connected.`}</EmptyState>}</Page>
  )
  const copyPrompt = () => navigator.clipboard.writeText(agentPrompt(library!.repo, name)).then(() => useUi.getState().toast({ text: 'Copied. Paste it to an agent in the project’s folder.' }))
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
            </div> : <p className="faint">Not in any project yet.</p>}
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
  const remove = () => confirmAction(`Remove ${skill} from ${project.name}?`, `Opens a pull request in ${project.repo}.`, 'Open a pull request', async () => {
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
          : copy?.state === 'edited' ? <p className="skill-note">Changed in this project, so it isn’t updated: {copy.edited.join(', ')}</p>
            : copy?.reason && <p className="skill-note">{copy.reason}</p>}
      {copy && !pull && copy.state !== 'edited' && <button type="button" className="link-btn skill-remove" onClick={remove}>Remove from project</button>}
    </article>
  )
}

/** What merging it does, in words: people know the skill, not the pull request. */
const doesOf = (pull: Pull) => (/^Update/i.test(pull.title) ? 'Merge it to update.' : /^Remove/i.test(pull.title) ? 'Merge it to remove the skill.' : 'Merge it to add the skill.')
function PullStep({ project, pull }: { project: Project; pull: SkillPull }) {
  const stop = pull.draft ? 'It is a draft.' : pull.mergeable === false ? `It conflicts with ${pull.base}.` : !pull.canPush ? 'Someone with write access has to merge it.' : null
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
  const remove = () => confirmAction(`Delete ${path}?`, `Committed to ${library.branch}.`, 'Delete file', async () => {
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
