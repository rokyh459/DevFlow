import React from 'react'
import { ExternalLink, KeyRound, Pencil, Plus, Settings2, ShieldCheck, ShieldOff, Trash2, UserMinus, UserPlus, Users, Variable as VariableIcon } from 'lucide-react'
import type { Project } from '../../core/model/schemas'
import type { RepoSnapshot } from '../../core/github/repo'
import { readKey } from '../../core/github/reads'
import { ACCESS, ACCESS_NAMES, collaborators, protection, variables, type Collaborator, type Protection, type Variable } from '../../core/github/safety'
import { rules } from '../../core/actions/github/safety'
import { ago, plural, useAuth } from '../../app/format'
import { repoAct } from '../../app/hooks'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Avatar, Button, ButtonLink, Card, CardHeader, Ghost, IconButton, Pill, Select } from '../../ui'
import { repoSettings } from '../account/forms'
import { PEOPLE, RULES, VARIABLES } from './samples'
import { useRead } from './useRead'

const REFUSED = 'GitHub didn’t accept it.'
const MAY: Record<string, string> = { pull: 'See the code and open issues', triage: 'Also sort issues and pull requests', push: 'Also push code and merge', maintain: 'Also change most settings', admin: 'Everything, also deleting the repo' }
const CHOICES = ACCESS.map(value => ({ value, label: ACCESS_NAMES[value], hint: MAY[value] }))

/** What decides how the repo is worked in: who may, the rules of its branches, and what its workflows are given. */
export function RepoSettings({ project, snap, branch }: { project: Project; snap: RepoSnapshot; branch: string }) {
  return (
    <div className="gh-settings">
      <Access project={project} repo={snap.repo} />
      <Rules project={project} repo={snap.repo} branch={branch} />
      <Variables project={project} repo={snap.repo} />
      <Card>
        <CardHeader title="The repo itself" icon={<Settings2 size={15} />} description="Description, topics, visibility, merging, and which parts are on." actions={<>
          <Button small icon={<Pencil size={13} />} onClick={() => void repoSettings(snap.repo)}>Change</Button>
          <ButtonLink size="s" variant="ghost" href={`${snap.url}/settings`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>All on GitHub</ButtonLink></>} />
      </Card>
    </div>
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
    <Card>
      <CardHeader title="Who has access" icon={<Users size={15} />} actions={<Button small icon={<UserPlus size={13} />} onClick={invite}>Invite</Button>} />
      {r.error ? <p className="notice amber">{r.error}</p> : <Ghost on={!r.data}><div className="rows">{list.map(c => {
        const fixed = c.login.toLowerCase() === owner || c.login.toLowerCase() === me
        return (
          <div key={c.login} className="row gh-row">
            <Avatar login={c.login} url={c.avatar} />
            <div className="gh-main"><span className="row-title">{c.login}</span><span className="faint">{c.login.toLowerCase() === owner ? 'Owner' : MAY[c.access] ?? c.access}</span></div>
            <div className="row-meta">{c.invitation && <Pill tone="amber">Invited</Pill>}
              {fixed || !(c.access in MAY) ? <span>{ACCESS_NAMES[c.access] ?? c.access}</span> : <Select size="s" aria-label={`What ${c.login} may do`} value={c.access} onChange={v => { if (v) change(c, v) }} options={CHOICES} />}
              {!fixed && <IconButton small label={c.invitation ? `Take back the invitation to ${c.login}` : `Remove ${c.login}`} onClick={() => remove(c)}><UserMinus size={15} /></IconButton>}</div>
          </div>)
      })}</div></Ghost>}
    </Card>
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
    <Card>
      <CardHeader title={<>Rules of <span className="mono">{branch}</span></>} icon={<ShieldCheck size={15} />} actions={r.data && <>
        {p.on && <Button small variant="ghost" icon={<ShieldOff size={13} />} onClick={() => confirmAction(`Take the protection off ${branch}?`, 'Anyone who can push can then rewrite or delete it.', 'Remove protection', async () => { if (await repoAct('branch.unprotect', { projectId: project.id, branch })) r.reload() })}>Remove</Button>}
        <Button small icon={p.on ? <Pencil size={13} /> : <ShieldCheck size={13} />} onClick={() => edit(p)}>{p.on ? 'Change' : 'Protect'}</Button></>} />
      {r.error ? <p className="notice amber">{r.error}</p> : <Ghost on={!r.data}>{p.on ? <dl className="facts">{rules(p).map(d => <React.Fragment key={d.label}><dt>{d.label}</dt><dd>{d.text}</dd></React.Fragment>)}</dl>
        : <p className="muted">Not protected here: anyone who can push can rewrite or delete it. A ruleset on GitHub may still apply.</p>}</Ghost>}
    </Card>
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
    <Card>
      <CardHeader title="Variables and secrets" icon={<KeyRound size={15} />} actions={<><Button small icon={<Plus size={13} />} onClick={() => edit()}>Variable</Button>
        <ButtonLink size="s" variant="ghost" href={`https://github.com/${repo}/settings/secrets/actions/new`} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>Secret on GitHub</ButtonLink></>} />
      {r.error ? <p className="notice amber">{r.error}</p> : <Ghost on={!r.data}>{!d.variables.length && !d.secrets.length ? <p className="muted">None yet. Workflows can read them without their values being in the code.</p> : <div className="rows">
        {d.variables.map(v => (
          <div key={v.name} className="row gh-row"><VariableIcon size={16} className="gh" /><div className="gh-main"><span className="row-title mono">{v.name}</span><span className="faint">{v.value}</span></div>
            <div className="row-meta"><span>{ago(v.updatedAt)}</span><IconButton small label={`Change ${v.name}`} onClick={() => edit(v)}><Pencil size={14} /></IconButton><IconButton small label={`Delete ${v.name}`} onClick={() => drop(v.name, false)}><Trash2 size={14} /></IconButton></div></div>))}
        {d.secrets.map(s => (
          <div key={s.name} className="row gh-row"><KeyRound size={16} className="gh" /><div className="gh-main"><span className="row-title mono">{s.name}</span><span className="faint">Secret: its value can’t be read</span></div>
            <div className="row-meta"><span>{ago(s.updatedAt)}</span><IconButton small label={`Delete ${s.name}`} onClick={() => drop(s.name, true)}><Trash2 size={14} /></IconButton></div></div>))}
      </div>}</Ghost>}
    </Card>
  )
}
