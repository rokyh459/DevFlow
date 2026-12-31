import React, { useMemo } from 'react'
import { GitBranch, Tag } from 'lucide-react'
import { readKey, tags } from '@devflow/core/github/reads'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import { Dropdown, type DropdownOption } from '@devflow/ui'
import { useRead } from './useRead'

/** Branches (the default first) and tags, as choices with their icons. */
export function useRefOptions(snap: RepoSnapshot, withTags = true): DropdownOption[] {
  const t = useRead(withTags ? readKey(snap.repo, 'tags', snap.at) : null, () => tags(snap.repo))
  return useMemo(() => {
    const branches = [...snap.branches].sort((a, b) => Number(b.name === snap.defaultBranch) - Number(a.name === snap.defaultBranch) || b.date.localeCompare(a.date))
    return [
      ...branches.map(b => ({ value: b.name, label: b.name, icon: <GitBranch size={14} />, group: 'Branches', description: b.name === snap.defaultBranch ? 'Default branch' : undefined, keywords: b.message })),
      ...(t.data?.items ?? []).map(x => ({ value: x.name, label: x.name, icon: <Tag size={14} />, group: 'Tags' })),
    ]
  }, [snap, t.data])
}

/** Choose a branch or tag. `value` null means the default branch. */
export function BranchPicker({ snap, value, onChange, label = 'Branch or tag', withTags = true, size = 's' }: {
  snap: RepoSnapshot; value: string | null; onChange: (ref: string) => void; label?: string; withTags?: boolean; size?: 's' | 'm'
}) {
  const options = useRefOptions(snap, withTags)
  const current = value ?? snap.defaultBranch ?? ''
  // A ref from a link that isn't among the latest still shows.
  const all = options.some(o => o.value === current) || !current ? options : [{ value: current, label: current, icon: <GitBranch size={14} /> }, ...options]
  return <Dropdown size={size} className="gh-ref-pick" label={label} value={current || null} options={all} searchable searchPlaceholder="Find a branch or tag…" onChange={v => v && onChange(v)} />
}
