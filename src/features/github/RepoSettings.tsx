import React, { useState } from 'react'
import { Archive, ExternalLink, Globe, KeyRound, Lock, Pencil, Plus, Settings2, ShieldCheck, ShieldOff, Trash2, UserMinus, UserPlus, Users, Variable as VariableIcon } from 'lucide-react'
import type { Project } from '../../core/model/schemas'
import type { RepoSnapshot } from '../../core/github/repo'
import { repo as readRepo, type Repo } from '../../core/github/account'
import { readKey } from '../../core/github/reads'
import { ACCESS, ACCESS_NAMES, collaborators, protection, variables, type Collaborator, type Protection, type Variable } from '../../core/github/safety'
import { rules } from '../../core/actions/github/safety'
import { ago, plural, useAuth } from '../../app/format'
import { repoAct } from '../../app/hooks'
import { confirmAction, openForm } from '../../app/FormDialog'
import { href, useRoute } from '../../app/router'
import { Avatar, Button, ButtonLink, Ghost, IconButton, Pill, Select, Switch } from '../../ui'
import { editRepoAbout } from '../account/forms'
import { REPOS } from '../account/samples'
import { accountAct } from '../account/shared'
import { SetGroup, SetNote, SetRow } from '../settings/parts'
import { PEOPLE, RULES, VARIABLES } from './samples'
import { useRead } from './useRead'

const REFUSED = 'GitHub didn’t accept it.'
const MAY: Record<string, string> = { pull: 'See the code and open issues', triage: 'Also sort issues and pull requests', push: 'Also push code and merge', maintain: 'Also change most settings', admin: 'Everything, also deleting the repo' }
const CHOICES = ACCESS.map(value => ({ value, label: ACCESS_NAMES[value], hint: MAY[value] }))

type Flag = 'issuesOn' | 'wikiOn' | 'projectsOn' | 'discussionsOn' | 'deleteMerged' | 'autoMerge'
const PARTS: [Flag, string][] = [['issuesOn', 'Issues'], ['discussionsOn', 'Discussions'], ['projectsOn', 'Projects'], ['wikiOn', 'Wiki']]
const MERGING: [Flag, string, string][] = [
  ['deleteMerged', 'Delete merged branches', 'A branch goes once its pull request is merged'], ['autoMerge', 'Allow auto-merge', 'A pull request can merge by itself once its checks pass'],
]
const ABOUT = { ...REPOS[0], admin: true, homepage: 'https://example.com', topics: ['typescript', 'tools'] }

const SECTIONS = [
  { id: 'general', label: 'General', icon: Settings2 }, { id: 'access', label: 'Access', icon: Users },
  { id: 'rules', label: 'Branch rules', icon: ShieldCheck }, { id: 'variables', label: 'Variables', icon: KeyRound },
] as const

/** What decides how the repo is worked in, one section at a time beside their list, the way DevFlow's own settings are. */
export function RepoSettings({ project, snap, branch }: { project: Project; snap: RepoSnapshot; branch: string }) {
  const { path, params } = useRoute(), asked = params.get('section'), open = SECTIONS.find(x => x.id === asked)?.id ?? 'general'
  return (
    <div className="gh-settings set-layout">
      <nav className="set-nav" aria-label="Repo settings">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <a key={id} href={href(path.join('/'), { ...Object.fromEntries(params), section: id })} aria-current={open === id ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{label}</a>))}
      </nav>
      {open === 'general' ? <General repo={snap.repo} url={snap.url} /> : open === 'access' ? <Access project={project} repo={snap.repo} />
        : open === 'rules' ? <Rules project={project} repo={snap.repo} branch={branch} /> : <Variables project={project} repo={snap.repo} />}
    </div>
  )
}

/** The open section: its name, one line about it, what can be added to it, then its cards. */
function Part({ title, about, actions, read, children }: { title: string; about: React.ReactNode; actions?: React.ReactNode; read: { data?: unknown; error?: string; reload(): void }; children: React.ReactNode }) {
  return (
    <section className="gh-set" aria-label={title}>
      <header><div><h2>{title}</h2><p>{about}</p></div>{actions && !read.error && <div className="gh-set-actions">{actions}</div>}</header>
      {read.error
        ? <div className="notice amber gh-scope"><span>{read.error}</span><Button small onClick={read.reload}>Try again</Button></div>
        : <Ghost on={!read.data}>{children}</Ghost>}
    </section>
  )
}

function General({ repo, url }: { repo: string; url: string }) {
  const read = useRead(readKey(repo, 'about'), () => readRepo(repo)), r = read.data ?? ABOUT, fixed = !r.admin || r.archived
  // A switch moves at once, and back if GitHub refuses.
  const [flipped, setFlipped] = useState<Partial<Record<Flag, boolean>>>({})
  const flip = async (k: Flag, v: boolean) => {
    setFlipped(f => ({ ...f, [k]: v }))
    if (!(await accountAct('account.repo.edit', { repo: r.fullName, [k]: v }))) setFlipped(f => ({ ...f, [k]: !v }))
  }
  const toggle = (k: Flag, title: string) => <Switch label={title} checked={flipped[k] ?? !!r[k]} disabled={fixed} onChange={v => void flip(k, v)} />
  return (
    <Part title="General" read={read} about={r.archived ? 'Archived, so nothing here can change until it is taken out of the archive.' : r.admin ? 'What the repo is, and which parts of GitHub it uses.' : 'Only an admin of the repo can change these.'}>
      <SetGroup label="About">
        <SetRow title={r.description || 'No description'} hint={r.homepage ? <a className="set-link" href={/^https?:\/\//i.test(r.homepage) ? r.homepage : `https://${r.homepage}`} target="_blank" rel="noreferrer">{r.homepage}</a> : 'No website'}
          below={r.topics.length > 0 && <div className="gh-topics">{r.topics.map(t => <Pill key={t}>{t}</Pill>)}</div>}>
          {!fixed && <Button small icon={<Pencil size={13} />} onClick={() => editRepoAbout(r, read.reload)}>Edit</Button>}
        </SetRow>
      </SetGroup>
      <SetGroup label="Features and merging">
        <div className="gh-set-pair">{PARTS.map(([k, title]) => <SetRow key={k} title={title}>{toggle(k, title)}</SetRow>)}</div>
        {MERGING.map(([k, title, hint]) => <SetRow key={k} title={title} hint={hint}>{toggle(k, title)}</SetRow>)}
      </SetGroup>
      <Reach r={r} reload={read.reload} />
      <SetNote><a href={`${url}/settings`} target="_blank" rel="noreferrer">Rename, transfer or delete it on GitHub</a></SetNote>
    </Part>
  )
}

/** Who can see it, and whether it still changes: last, and always asked about first. */
function Reach({ r, reload }: { r: Repo; reload(): void }) {
  const set = (change: { private?: boolean; archived?: boolean }) => async () => { if (await accountAct('account.repo.edit', { repo: r.fullName, ...change })) reload() }
  const visibility = () => (r.private
    ? confirmAction(`Make ${r.name} public?`, 'Everyone can then see the code and its whole history.', 'Make public', set({ private: false }))
    : confirmAction(`Make ${r.name} private?`, 'Only people with access can then see it. It loses its stars and watchers.', 'Make private', set({ private: true })))
  const archive = () => (r.archived
    ? void set({ archived: false })()
    : confirmAction(`Archive ${r.name}?`, 'It becomes read-only for everyone, until it is taken out of the archive.', 'Archive', set({ archived: true })))
  return (
    <SetGroup label="Visibility and archive">
      <SetRow icon={r.private ? <Lock size={15} /> : <Globe size={15} />} title={r.private ? 'Private' : 'Public'} hint={r.private ? 'Only people with access can see it' : 'Everyone can see the code and its history'}>
        {r.admin && !r.archived && <Button small onClick={visibility}>{r.private ? 'Make public…' : 'Make private…'}</Button>}
      </SetRow>
      <SetRow icon={<Archive size={15} />} title={r.archived ? 'Archived' : 'Not archived'} hint={r.archived ? 'Read-only for everyone' : 'Archiving makes it read-only for everyone'}>
        {r.admin && <Button small variant={r.archived ? undefined : 'danger'} onClick={archive}>{r.archived ? 'Take out of the archive' : 'Archive…'}</Button>}
      </SetRow>
    </SetGroup>
  )
}

function Access({ project, repo }: { project: Project; repo: string }) {
  const r = useRead(readKey(repo, 'people'), () => collaborators(repo)), me = useAuth()?.login.toLowerCase(), owner = repo.split('/')[0].toLowerCase()
  const list = r.data ?? PEOPLE, base = { projectId: project.id }
  const set = async (login: string, access: string) => { const ok = await repoAct('access.set', { ...base, login, access }); if (ok) r.reload(); return ok }
  const invite = () => openForm({
    title: 'Invite someone', description: repo, submitLabel: 'Invite', icon: <UserPlus size={16} />,
    fields: [{ key: 'login', label: 'GitHub username', required: true, placeholder: 'octocat' }, { key: 'access', label: 'They may', type: 'select', initial: 'push', options: CHOICES }],
    onSubmit: async v => { if (!(await set(v.login.replace(/^@/, ''), v.access))) return REFUSED },
  })
  const remove = (c: Collaborator) => confirmAction(c.invitation ? `Take back the invitation to ${c.login}?` : `Remove ${c.login}?`, c.invitation ? 'They can’t accept it any more.' : 'They can’t open a private repo any more, or push to this one.', c.invitation ? 'Take it back' : 'Remove', async () => { if (await repoAct('access.remove', { ...base, login: c.login })) r.reload() })
  // An admin can take the repo away from everyone else, so a slip of the list isn't enough for that one.
  const change = (c: Collaborator, access: string) => (access === c.access ? undefined : access === 'admin' ? confirmAction(`Make ${c.login} an admin?`, 'They can then change every setting, remove people and delete the repo.', 'Make admin', () => set(c.login, access)) : void set(c.login, access))
  return (
    <Part title="Access" read={r} about="Who may work in the repo, and how far." actions={<Button small icon={<UserPlus size={13} />} onClick={invite}>Invite</Button>}>
      <SetGroup label="Who has access">{list.map(c => {
        const login = c.login.toLowerCase(), fixed = login === owner || login === me
        return (
          <SetRow key={c.login} icon={<Avatar login={c.login} url={c.avatar} />} hint={login === owner ? 'Owner' : MAY[c.access] ?? c.access}
            title={<>{c.login}{login === me && <span className="faint">you</span>}{c.invitation && <Pill tone="amber">Invited</Pill>}</>}>
            {fixed || !(c.access in MAY) ? <span className="muted">{ACCESS_NAMES[c.access] ?? c.access}</span> : <Select size="s" aria-label={`What ${c.login} may do`} value={c.access} onChange={v => { if (v) change(c, v) }} options={CHOICES} />}
            {!fixed && <IconButton small label={c.invitation ? `Take back the invitation to ${c.login}` : `Remove ${c.login}`} onClick={() => remove(c)}><UserMinus size={15} /></IconButton>}
          </SetRow>)
      })}</SetGroup>
    </Part>
  )
}

function Rules({ project, repo, branch }: { project: Project; repo: string; branch: string }) {
  const r = useRead(readKey(repo, 'protection', branch), () => protection(repo, branch)), p = r.data ?? RULES
  const on = (v: boolean) => (v ? 'true' : '')
  const edit = (was: Protection) => openForm({
    title: was.on ? `Rules of ${branch}` : `Protect ${branch}`, submitLabel: was.on ? 'Save rules' : 'Protect branch', icon: <ShieldCheck size={16} />,
    fields: [
      { key: 'reviews', label: 'To change it', type: 'select', initial: was.reviews === null ? 'none' : String(was.reviews), options: [{ value: 'none', label: 'Push to it directly' }, { value: '0', label: 'A pull request' }, ...[1, 2, 3, 4, 5, 6].map(n => ({ value: String(n), label: `A pull request with ${plural(n, 'approval')}` }))] },
      { key: 'staleReviews', label: 'New commits void the approvals', type: 'checkbox', initial: on(was.staleReviews) },
      { key: 'checks', label: 'Checks that must pass', initial: was.checks.join(', '), hint: 'Their names as GitHub shows them, separated by commas.' },
      { key: 'upToDate', label: 'The pull request must be up to date with the branch', type: 'checkbox', initial: on(was.upToDate) },
      { key: 'conversations', label: 'Every conversation must be resolved', type: 'checkbox', initial: on(was.conversations) },
      { key: 'linear', label: 'No merge commits', type: 'checkbox', initial: on(was.linear) },
      { key: 'admins', label: 'Also for admins', type: 'checkbox', initial: on(was.admins) },
      { key: 'forcePush', label: 'Allow force pushes', type: 'checkbox', initial: on(was.on && was.forcePush), hint: 'They can rewrite the branch’s history.' },
      { key: 'deletion', label: 'Allow deleting it', type: 'checkbox', initial: on(was.on && was.deletion) },
    ],
    onSubmit: async v => {
      const is = (k: string) => v[k] === 'true'
      const ok = await repoAct('branch.protect', { projectId: project.id, branch, reviews: v.reviews === 'none' ? null : Number(v.reviews), checks: v.checks.split(',').map(c => c.trim()).filter(Boolean),
        staleReviews: is('staleReviews'), upToDate: is('upToDate'), conversations: is('conversations'), linear: is('linear'), admins: is('admins'), forcePush: is('forcePush'), deletion: is('deletion') })
      if (!ok) return REFUSED
      r.reload()
    },
  })
  return (
    <Part title="Branch rules" read={r} about="What a change must pass before it lands on the branch picked above.">
      <SetGroup label={`Rules of ${branch}`}>
        <SetRow on={p.on} icon={p.on ? <ShieldCheck size={15} /> : <ShieldOff size={15} />} title={<><span className="mono">{branch}</span><Pill tone={p.on ? 'green' : 'amber'}>{p.on ? 'Protected' : 'Not protected'}</Pill></>}
          hint={p.on ? 'Changes have to follow the rules below' : 'Anyone who can push can rewrite or delete it'}
          below={p.on && <dl className="facts">{rules(p).map(d => <React.Fragment key={d.label}><dt>{d.label}</dt><dd>{d.text}</dd></React.Fragment>)}</dl>}>
          {p.on && <Button small variant="ghost" onClick={() => confirmAction(`Take the protection off ${branch}?`, 'Anyone who can push can then rewrite or delete it.', 'Remove protection', async () => { if (await repoAct('branch.unprotect', { projectId: project.id, branch })) r.reload() })}>Remove</Button>}
          <Button small icon={p.on ? <Pencil size={13} /> : <ShieldCheck size={13} />} onClick={() => edit(p)}>{p.on ? 'Change' : 'Protect'}</Button>
        </SetRow>
      </SetGroup>
      <SetNote>Rulesets made on GitHub aren’t shown here, and may still apply.</SetNote>
    </Part>
  )
}

function Variables({ project, repo }: { project: Project; repo: string }) {
  const r = useRead(readKey(repo, 'variables'), () => variables(repo)), d = r.data ?? VARIABLES, base = { projectId: project.id }
  const edit = (v?: Variable) => openForm({
    title: v ? `Change ${v.name}` : 'New variable', description: 'Workflows read it as vars.NAME. Anyone who can write to the repo can see it, so never put a secret in one.', submitLabel: 'Save', icon: <VariableIcon size={16} />,
    fields: [...(v ? [] : [{ key: 'name', label: 'Name', required: true, placeholder: 'NODE_VERSION' }]), { key: 'value', label: 'Value', type: 'textarea' as const, required: true, initial: v?.value }],
    onSubmit: async x => { if (!(await repoAct('variable.set', { ...base, name: v?.name ?? x.name.trim().toUpperCase().replace(/[\s-]+/g, '_'), value: x.value }))) return REFUSED; r.reload() },
  })
  const drop = (name: string, secret: boolean) => confirmAction(`Delete ${name}?`, `Workflows that use this ${secret ? 'secret' : 'variable'} get nothing for it.${secret ? ' GitHub can’t give its value back.' : ''}`, 'Delete', async () => { if (await repoAct('variable.delete', { ...base, name, secret })) r.reload() })
  return (
    <Part title="Variables and secrets" read={r} about="What Actions workflows can read without it being in the code." actions={<>
      <ButtonLink size="s" variant="ghost" href={`https://github.com/${repo}/settings/secrets/actions/new`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>Secret on GitHub</ButtonLink>
      <Button small icon={<Plus size={13} />} onClick={() => edit()}>Add variable</Button></>}>
      <SetGroup label="Variables and secrets">
        {d.variables.map(v => (
          <SetRow key={v.name} icon={<VariableIcon size={15} />} title={<span className="mono">{v.name}</span>} hint={<span className="gh-set-value">{v.value}</span>}>
            <span className="faint">{ago(v.updatedAt)}</span><IconButton small label={`Change ${v.name}`} onClick={() => edit(v)}><Pencil size={14} /></IconButton><IconButton small label={`Delete ${v.name}`} onClick={() => drop(v.name, false)}><Trash2 size={14} /></IconButton>
          </SetRow>))}
        {d.secrets.map(x => (
          <SetRow key={`secret ${x.name}`} icon={<KeyRound size={15} />} title={<span className="mono">{x.name}</span>} hint="Secret, its value can’t be read">
            <span className="faint">{ago(x.updatedAt)}</span><IconButton small label={`Delete ${x.name}`} onClick={() => drop(x.name, true)}><Trash2 size={14} /></IconButton>
          </SetRow>))}
        {!d.variables.length && !d.secrets.length && <p className="gh-set-none">None yet. A variable is for what anyone may see, like a version; a secret is for tokens and passwords.</p>}
      </SetGroup>
    </Part>
  )
}
