import React, { useState } from 'react'
import { Bell, BookMarked, Code2, GitFork, Link2, Plus, Smile, SquarePen, Trash2, UserRound } from 'lucide-react'
import { gistTitle, repo as readRepo, type Gist, type Profile, type Repo } from '../../core/github/account'
import { standing, type Standing } from '../../core/github/safety'
import { openForm } from '../../app/FormDialog'
import { useUi } from '../../app/state'
import { Button, Checkbox, Field, IconButton, Input, TextArea, WindowForm, openWindow } from '../../ui'
import { accountAct } from './shared'

const REFUSED = 'GitHub didn’t accept it.'
/** Only the fields that differ from what was there. */
const changed = <T extends object>(next: T, was: T) => Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof T])))

export const editProfile = (p: Profile) => openForm({
  title: 'Edit profile', description: 'Everyone sees this on your GitHub profile.', submitLabel: 'Save profile', icon: <UserRound size={16} />,
  fields: [
    { key: 'name', label: 'Name', initial: p.name }, { key: 'bio', label: 'Bio', type: 'textarea', initial: p.bio, hint: 'Up to 160 characters.' },
    { key: 'company', label: 'Company', half: true, initial: p.company }, { key: 'location', label: 'Location', half: true, initial: p.location },
    { key: 'blog', label: 'Website', half: true, initial: p.blog }, { key: 'twitter', label: 'X username', half: true, initial: p.twitter },
    { key: 'hireable', label: 'Available for hire', type: 'checkbox', initial: p.hireable ? 'true' : '' },
  ],
  onSubmit: async v => {
    if (v.bio.length > 160) return `The bio is ${v.bio.length} characters long; GitHub allows 160.`
    const { name, bio, company, location, blog, twitter } = v
    const next = changed({ name, bio, company, location, blog, twitter: twitter.replace(/^@/, ''), hireable: v.hireable === 'true' }, { name: p.name, bio: p.bio, company: p.company, location: p.location, blog: p.blog, twitter: p.twitter, hireable: p.hireable })
    if (Object.keys(next).length && !(await accountAct('account.profile.edit', next))) return REFUSED
  },
})

const ENDS: [string, string, (d: Date) => void][] = [
  ['30m', 'In 30 minutes', d => d.setMinutes(d.getMinutes() + 30)], ['4h', 'In 4 hours', d => d.setHours(d.getHours() + 4)],
  ['today', 'At the end of today', d => d.setHours(23, 59, 59, 0)], ['week', 'In a week', d => d.setDate(d.getDate() + 7)],
]
export const editStatus = (p: Profile) => openForm({
  title: 'Set status', submitLabel: 'Set status', icon: <Smile size={16} />, description: 'Leave everything empty to clear it.',
  fields: [
    { key: 'emoji', label: 'Emoji', initial: p.status?.emoji ?? '', placeholder: '🎯', half: true }, { key: 'ends', label: 'Clear it', type: 'select', half: true, options: ENDS.map(([value, label]) => ({ value, label })) },
    { key: 'message', label: 'What’s happening?', initial: p.status?.message ?? '', hint: 'Up to 80 characters.' },
    { key: 'busy', label: 'Busy: people who mention you see that you may be slow to answer', type: 'checkbox', initial: p.status?.busy ? 'true' : '' },
  ],
  onSubmit: async v => {
    const at = new Date(), end = ENDS.find(([k]) => k === v.ends)
    end?.[2](at)
    if (!(await accountAct('account.status.set', { ...(v.emoji ? { emoji: v.emoji } : {}), ...(v.message ? { message: v.message } : {}), busy: v.busy === 'true', ...(end ? { expiresAt: at.toISOString() } : {}) }))) return REFUSED
  },
})

export const editLinks = (p: Profile) => openForm({
  title: 'Profile links', description: 'Up to four links to you elsewhere, one on each line.', submitLabel: 'Save links', icon: <Link2 size={16} />,
  fields: [{ key: 'links', label: 'Links', type: 'textarea', initial: p.socials.map(s => s.url).join('\n'), placeholder: 'https://www.linkedin.com/in/you' }],
  onSubmit: async v => {
    const next = [...new Set(v.links.split(/\s+/).filter(Boolean))], had = p.socials.map(s => s.url)
    if (next.length > 4) return 'GitHub has room for four.'
    const bad = next.find(u => !/^https?:\/\/\S+\.\S+/i.test(u))
    if (bad) return `“${bad}” isn’t a web address. Start it with https://.`
    const add = next.filter(u => !had.includes(u)), remove = had.filter(u => !next.includes(u))
    if ((add.length || remove.length) && !(await accountAct('account.social.edit', { add, remove }))) return REFUSED
  },
})

export const followSomeone = () => openForm({
  title: 'Follow someone', submitLabel: 'Follow', icon: <UserRound size={16} />, fields: [{ key: 'login', label: 'GitHub username', required: true, placeholder: 'octocat' }],
  onSubmit: async v => { if (!(await accountAct('account.follow', { login: v.login.replace(/^@/, '') }))) return REFUSED },
})

export const newRepo = () => openForm({
  title: 'New repository', description: 'On your own GitHub account.', submitLabel: 'Create repository', icon: <BookMarked size={16} />,
  fields: [
    { key: 'name', label: 'Name', required: true, placeholder: 'my-project' }, { key: 'description', label: 'Description' },
    { key: 'private', label: 'Private', type: 'checkbox', initial: 'true', hint: 'Only you and people you invite can see it.' }, { key: 'readme', label: 'Start with a README', type: 'checkbox', initial: 'true' },
  ],
  onSubmit: async v => { if (!(await accountAct('account.repo.create', { name: v.name.replace(/\s+/g, '-'), description: v.description, private: v.private === 'true', readme: v.readme === 'true' }))) return REFUSED },
})

const toTopics = (typed = '') => typed.toLowerCase().split(',').map(t => t.trim().replace(/\s+/g, '-')).filter(Boolean)
/** Only what the repo says about itself; its switches are on the page this opens from. */
export const editRepoAbout = (r: Repo, then: () => void) => openForm({
  title: `About ${r.name}`, description: r.fullName, submitLabel: 'Save', icon: <BookMarked size={16} />,
  fields: [{ key: 'description', label: 'Description', initial: r.description }, { key: 'homepage', label: 'Website', initial: r.homepage }, { key: 'topics', label: 'Topics', initial: r.topics.join(', '), hint: 'Separated by commas.' }],
  onSubmit: async v => {
    const next = changed({ description: v.description, homepage: v.homepage, topics: toTopics(v.topics) }, { description: r.description, homepage: r.homepage, topics: r.topics })
    if (!Object.keys(next).length) return
    if (!(await accountAct('account.repo.edit', { repo: r.fullName, ...next }))) return REFUSED
    then()
  },
})

/** A repo's settings. Read first: a list doesn't say everything. */
export async function repoSettings(fullName: string) {
  let r: Repo
  try { r = await readRepo(fullName) } catch (e) { return useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }
  const check = (key: string, label: string, on: boolean | null, hint?: string) => ({ key, label, type: 'checkbox' as const, initial: on ? 'true' : '', hint })
  openForm({
    title: `Settings of ${r.name}`, description: r.archived ? 'This repo is archived. Take that off to change the rest.' : r.fullName, submitLabel: 'Save settings', icon: <BookMarked size={16} />,
    fields: [
      ...(r.archived ? [] : [
        { key: 'description', label: 'Description', initial: r.description }, { key: 'homepage', label: 'Website', initial: r.homepage },
        { key: 'topics', label: 'Topics', initial: r.topics.join(', '), hint: 'Separated by commas.' },
        check('issuesOn', 'Issues', r.issuesOn), check('wikiOn', 'Wiki', r.wikiOn), check('projectsOn', 'Projects', r.projectsOn), check('discussionsOn', 'Discussions', r.discussionsOn),
        check('deleteMerged', 'Delete branches once they are merged', r.deleteMerged), check('autoMerge', 'Let pull requests merge by themselves once their checks pass', r.autoMerge),
        check('private', 'Private', r.private, r.private ? 'Untick it and everyone can see the code and its history.' : 'Making it private removes its stars and watchers.'),
      ]),
      check('archived', 'Archived', r.archived, 'Read-only for everyone, until this is taken off.'),
    ],
    onSubmit: async v => {
      const on = (k: string) => v[k] === 'true'
      const topics = toTopics(v.topics)
      const next = r.archived ? changed({ archived: on('archived') }, { archived: true })
        : changed({ description: v.description, homepage: v.homepage, topics, issuesOn: on('issuesOn'), wikiOn: on('wikiOn'), projectsOn: on('projectsOn'), discussionsOn: on('discussionsOn'), deleteMerged: on('deleteMerged'), autoMerge: on('autoMerge'), private: on('private'), archived: on('archived') },
          { description: r.description, homepage: r.homepage, topics: r.topics, issuesOn: r.issuesOn, wikiOn: r.wikiOn, projectsOn: r.projectsOn, discussionsOn: r.discussionsOn, deleteMerged: !!r.deleteMerged, autoMerge: !!r.autoMerge, private: r.private, archived: r.archived })
      if (Object.keys(next).length && !(await accountAct('account.repo.edit', { repo: r.fullName, ...next }))) return REFUSED
    },
  })
}

/** How much the person hears of a repo. */
export async function watchRepo(fullName: string, then?: () => void) {
  let now: Standing
  try { now = await standing(fullName) } catch (e) { return useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }
  openForm({
    title: `Notifications of ${fullName.split('/')[1]}`, description: fullName, submitLabel: 'Save', icon: <Bell size={16} />,
    fields: [{ key: 'watching', label: 'Tell me about', type: 'select', initial: now.watching, options: [{ value: 'default', label: 'Only what concerns me' }, { value: 'all', label: 'All activity' }, { value: 'ignore', label: 'Nothing' }] }],
    onSubmit: async v => { if (v.watching !== now.watching && !(await accountAct('account.watch', { repo: fullName, watching: v.watching }))) return REFUSED; then?.() },
  })
}
export const forkRepo = (fullName: string) => openForm({
  title: `Fork ${fullName}`, description: 'A copy on your account, to change as you like.', submitLabel: 'Fork', icon: <GitFork size={16} />,
  fields: [{ key: 'name', label: 'Name', required: true, initial: fullName.split('/')[1] }, { key: 'one', label: 'Only the default branch', type: 'checkbox', initial: 'true' }],
  onSubmit: async v => { if (!(await accountAct('account.fork', { repo: fullName, name: v.name.replace(/\s+/g, '-'), defaultBranchOnly: v.one === 'true' }))) return REFUSED },
})

interface Draft { key: number; was: string | null; name: string; content: string }
/** A new gist, or a change to one, with any number of files. */
export const openGist = (gist?: Gist) => { openWindow(close => <GistForm gist={gist} close={close} />, { icon: gist ? <SquarePen size={16} /> : <Code2 size={16} />, ...(gist ? { id: `gist:${gist.id}` } : {}) }) }

function GistForm({ gist, close }: { gist?: Gist; close: () => void }) {
  const [description, setDescription] = useState(gist?.description ?? '')
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<Draft[]>(() => gist ? gist.files.map((f, key) => ({ key, was: f.name, name: f.name, content: f.content ?? '' })) : [{ key: 0, was: null, name: '', content: '' }])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (key: number, p: Partial<Draft>) => setFiles(fs => fs.map(f => (f.key === key ? { ...f, ...p } : f)))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const names = files.map(f => f.name.trim())
    if (names.some(n => !n)) return setError('Give every file a name, with its ending: notes.md')
    if (new Set(names).size < names.length) return setError('Two files have the same name.')
    if (files.some(f => !f.content.trim())) return setError('A file can’t be empty.')
    setBusy(true); setError(null)
    let r
    if (gist) {
      const edits = [
        ...gist.files.filter(g => !files.some(f => f.was === g.name)).map(g => ({ name: g.name, content: null })),
        ...files.map(f => { const was = gist.files.find(g => g.name === f.was); return { name: f.was ?? f.name.trim(), ...(f.was && f.name.trim() !== f.was ? { rename: f.name.trim() } : {}), ...(was?.content !== f.content ? { content: f.content } : {}) } }).filter(f => 'rename' in f || 'content' in f),
      ]
      if (!edits.length && description === gist.description) return close()
      r = await accountAct('account.gist.edit', { id: gist.id, ...(description !== gist.description ? { description } : {}), files: edits })
    } else r = await accountAct('account.gist.create', { description, public: open, files: files.map(f => ({ name: f.name.trim(), content: f.content })) })
    setBusy(false)
    if (r) close()
    else setError(REFUSED)
  }
  return (
    <WindowForm size="l" title={gist ? 'Edit gist' : 'New gist'} name={gist ? gistTitle(gist) : description || files[0]?.name} onSubmit={save}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{gist ? 'Save gist' : open ? 'Create public gist' : 'Create secret gist'}</Button></>}>
      <div className="form-grid">
        <Field label="Description"><Input autoFocus value={description} onChange={e => setDescription(e.target.value)} /></Field>
        {files.map(f => (
          <fieldset key={f.key} className="gist-file">
            <div className="gist-file-head"><Field label="File name"><Input value={f.name} placeholder="notes.md" onChange={e => set(f.key, { name: e.target.value })} /></Field>
              {files.length > 1 && <IconButton small label={`Remove ${f.name || 'this file'}`} onClick={() => setFiles(fs => fs.filter(x => x.key !== f.key))}><Trash2 size={14} /></IconButton>}</div>
            <Field label="Contents"><TextArea className="code-edit" rows={10} spellCheck={false} value={f.content} onChange={e => set(f.key, { content: e.target.value })} /></Field>
          </fieldset>
        ))}
        <div><Button small icon={<Plus size={13} />} onClick={() => setFiles(fs => [...fs, { key: Math.max(0, ...fs.map(f => f.key)) + 1, was: null, name: '', content: '' }])}>Add a file</Button></div>
        {!gist && <div><Checkbox checked={open} onChange={setOpen} label="Public" /><p className="field-hint">A secret gist isn’t listed anywhere, but anyone with its link can read it.</p></div>}
        {error && <p className="notice red" role="alert">{error}</p>}
      </div>
    </WindowForm>
  )
}
