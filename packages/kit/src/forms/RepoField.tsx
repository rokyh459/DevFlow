import React, { useEffect, useState } from 'react'
import { GitBranch, Lock } from 'lucide-react'
import { github } from '@devflow/core/github/token'
import { parseRepo } from '@devflow/core/github/types'
import { Dropdown, Field, Input } from '@devflow/ui'

type RepoItem = Awaited<ReturnType<Awaited<ReturnType<typeof github>>['listRepos']>>[number]

/** Your repos, most recently pushed first; or type any owner/name. */
export function RepoField({ value, onChange, used }: { value: string | null; onChange: (repo: string | null) => void; /** The connected ones, in lower case; they are marked. */ used: string[] }) {
  const [repos, setRepos] = useState<RepoItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => { github().then(g => g.listRepos()).then(setRepos, e => setError((e as Error).message)) }, [])
  if (typed !== null || error) {
    return (
      <Field label="Repository" required hint={error ? `${error}` : undefined}
        aside={!error && <button type="button" className="link-btn" onClick={() => { setTyped(null); onChange(null) }}>Choose from your repos</button>}>
        <Input autoFocus={typed !== null} value={typed ?? value ?? ''} placeholder="owner/name or a GitHub address" spellCheck={false}
          onChange={e => { setTyped(e.target.value); onChange(parseRepo(e.target.value)) }} />
      </Field>
    )
  }
  const options = (repos ?? []).map(r => ({ value: r.fullName, label: r.fullName, icon: r.private ? <Lock size={13} /> : <GitBranch size={13} />, description: used.includes(r.fullName.toLowerCase()) ? 'Already connected' : r.description?.slice(0, 80) || undefined, disabled: used.includes(r.fullName.toLowerCase()) }))
  return (
    <Field label="Repository" required aside={<button type="button" className="link-btn" onClick={() => setTyped('')}>Not in the list?</button>}>
      <Dropdown value={value} options={value && !options.some(o => o.value === value) ? [{ value, label: value }, ...options] : options} onChange={onChange} searchable searchPlaceholder="Find a repo…"
        placeholder={repos ? 'Choose a repo' : 'Loading your repos…'} label="Repository" emptyText={repos ? 'No repo matches' : 'Loading your repos…'} />
    </Field>
  )
}
