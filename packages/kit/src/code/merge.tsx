import React, { useEffect, useState } from 'react'
import { GitBranch, GitCommitHorizontal, GitMerge, ListEnd, TriangleAlert } from 'lucide-react'
import type { Pull } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { Button, RadioGroup, WindowForm, openWindow } from '@devflow/ui'
import { plural } from '../data/format'
import { previewRepoAction } from '@devflow/core/actions/repoActions'
import { repoAct, useBusy, useSnapshot } from '../data/hooks'
import { ChecksMark, DiffCount } from './marks'

/** Asks how to merge it, showing what it changes, and merges it. */
export const mergePull = (project: Project, pull: Pull, onMerged?: () => void) => {
  openWindow(close => <MergeForm project={project} opened={pull} onClose={close} onMerged={onMerged} />, { id: `merge-${project.repo}-${pull.number}`, icon: <GitMerge size={16} /> })
}
function MergeForm({ project, opened, onClose, onMerged }: { project: Project; opened: Pull; onClose: () => void; onMerged?: () => void }) {
  // As it is now: there can be new commits while this is open.
  const pull = useSnapshot(project.repo)?.pulls.find(p => p.number === opened.number) ?? opened
  const [method, setMethod] = useState<'squash' | 'merge' | 'rebase'>('squash')
  const [state, setState] = useState<'checking' | 'ready' | 'conflicts'>('checking')
  const [error, setError] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const input = { projectId: project.id, number: pull.number, method, sha: pull.headSha }
  // Asks GitHub again: what is on this page can be a few minutes old.
  useEffect(() => {
    let gone = false
    setState('checking'); setError(null)
    previewRepoAction('pr.merge', input).then(p => { if (!gone) setState(p.details.some(d => d.label === 'Conflicts') ? 'conflicts' : 'ready') }, e => { if (!gone) setError((e as Error).message) })
    return () => { gone = true }
  }, [pull.headSha])
  const conflicts = state === 'conflicts' || pull.mergeable === false
  const warn = pull.checks === 'failing' ? 'Its checks fail.' : pull.checks === 'running' ? 'Its checks are still running.' : pull.review === 'changes' ? 'A reviewer asked for changes.' : null
  return (
    <WindowForm title={`Merge #${pull.number} into ${pull.base}?`}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('pr.merge', input)) { onClose(); onMerged?.() } }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon={<GitMerge size={14} />} loading={busy} disabled={state !== 'ready' || conflicts || !!error}>Merge</Button></>}>
      <div className="form-grid">
        <div className="merge-sum">
          <div className="merge-sum-what"><strong>{pull.title}</strong><span><GitBranch size={13} aria-hidden="true" /><span className="mono">{pull.head}</span></span></div>
          <div className="merge-sum-size">
            <span>{plural(pull.files, 'file')}</span><DiffCount additions={pull.additions} deletions={pull.deletions} />
            <ChecksMark checks={pull.checks} />
            <span className="mono merge-sum-sha" title="The last commit in it">{pull.headSha.slice(0, 7)}</span>
          </div>
        </div>
        {error ? <p className="notice red"><TriangleAlert size={15} />{error}</p>
          : conflicts ? <p className="notice red"><TriangleAlert size={15} /><span>It conflicts with {pull.base}. <a href={`${pull.url}/conflicts`} target="_blank" rel="noreferrer">Resolve on GitHub</a></span></p>
            : warn && <p className="notice amber"><TriangleAlert size={15} />{warn}</p>}
        <RadioGroup legend="How to merge" variant="cards" columns={1} value={method} onChange={setMethod} options={[
          { value: 'squash', label: 'Squash into one commit', description: 'One commit', icon: <GitCommitHorizontal size={16} /> },
          { value: 'merge', label: 'Merge commit', description: 'Every commit, plus a merge commit', icon: <GitMerge size={16} /> },
          { value: 'rebase', label: 'Rebase', description: 'Every commit, in a straight line', icon: <ListEnd size={16} /> },
        ]} />
      </div>
    </WindowForm>
  )
}
