import { useState } from 'react'
import { splitRepo } from '@devflow/core/github/types'
import { DEFAULT_WORKSPACE } from '@devflow/core/workspace/scope'
import { WORKSPACE_BRANCH, type FoundBackup } from '@devflow/backend/github/sync/findBackups'
import { WorkspaceMark } from '@devflow/kit/workspace/WorkspaceMark'
import { Button, Dropdown, Field, type DropdownOption } from '@devflow/ui'

const NEW = 'new'
const listed = new Intl.ListFormat('en')
export interface Choice { repos: { fullName: string; workspaces: string[]; own?: true }[]; restorable: FoundBackup[] }

interface Props {
  name: string
  login: string
  choice: Choice
  /** What a new repo would be called. */
  fresh: string
  busy: boolean
  pick: (how: { join?: string; fresh?: boolean }) => Promise<void>
  restore: (b: FoundBackup) => Promise<void>
}

/** A workspace that has just been made: the repo it backs up to, or one from a backup in its place. */
export function ChooseBackup({ name, login, choice: { repos, restorable }, fresh, busy, pick, restore }: Props) {
  const [to, setTo] = useState(repos.find(r => r.own)?.fullName ?? NEW)
  const [going, setGoing] = useState<string | null>(null)
  const run = async (what: string, act: () => Promise<void>) => { setGoing(what); await act(); setGoing(null) }
  // Whose repo it is matters only when it is someone else's.
  const short = (fullName: string) => { const { owner, repo } = splitRepo(fullName); return owner.toLowerCase() === login.toLowerCase() ? repo : fullName }
  const options: DropdownOption[] = [
    { value: NEW, label: fresh, description: 'New' },
    ...repos.map(r => ({ value: r.fullName, label: short(r.fullName), description: r.own ? `Has a backup of ${name}` : `Shared with ${listed.format(r.workspaces)}` })),
  ]
  const nameOf = (b: FoundBackup) => b.meta.workspace?.name ?? 'Personal'
  /** Where it is, only for those that look the same without it. */
  const placeOf = (b: FoundBackup) => (restorable.filter(o => nameOf(o) === nameOf(b)).length < 2 ? null
    : `${short(b.fullName)}${b.branch.startsWith(WORKSPACE_BRANCH) ? ` · ${b.branch.slice(WORKSPACE_BRANCH.length)}` : ''}`)
  return (
    <>
      <h1>Back up {name}</h1>
      <form className="signin-pick" onSubmit={e => { e.preventDefault(); void run('start', () => pick(to === NEW ? { fresh: true } : { join: to })) }}>
        <Field label="Private GitHub repo"><Dropdown value={to} options={options} disabled={busy} onChange={v => setTo(v ?? NEW)} /></Field>
        <Button type="submit" size="l" variant="primary" block loading={going === 'start'} disabled={busy}>Continue</Button>
      </form>
      {restorable.length > 0 && <section className="signin-restore" aria-labelledby="signin-restore">
        <h2 id="signin-restore">Or restore a backup</h2>
        <ul>
          {restorable.map(b => {
            const key = `${b.fullName}#${b.branch}`, meta = b.meta.workspace, place = placeOf(b)
            return <li key={key}>
              <WorkspaceMark ws={{ name: nameOf(b), logo: { emoji: meta?.emoji, image: meta?.image }, color: meta?.color ?? (meta && meta.id !== DEFAULT_WORKSPACE ? 'gray' : 'blue') }} />
              <span><strong>{nameOf(b)}</strong>{place && <small>{place}</small>}</span>
              <Button size="s" aria-label={`Restore ${nameOf(b)}${place ? ` from ${place}` : ''}`} loading={going === key} disabled={busy} onClick={() => void run(key, () => restore(b))}>Restore</Button>
            </li>
          })}
        </ul>
      </section>}
    </>
  )
}
