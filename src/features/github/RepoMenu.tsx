import React from 'react'
import { Bell, GitFork, MoreHorizontal, Search, Star, StarOff } from 'lucide-react'
import { standing } from '../../core/github/safety'
import { readKey } from '../../core/github/reads'
import { navigate } from '../../app/router'
import { IconButton, Menu } from '../../ui'
import { forkRepo, watchRepo } from '../account/forms'
import { accountAct } from '../account/shared'
import { useRead } from './useRead'

/** What the person does with a repo as themself: star it, hear of it, copy it, search it. */
export function RepoMenu({ repo }: { repo: string }) {
  const r = useRead(readKey(repo, 'standing'), () => standing(repo)), starred = !!r.data?.starred
  return <Menu<'star' | 'watch' | 'fork' | 'search'> label={`More for ${repo}`} placement="bottom-end" onPick={v => {
    if (v === 'star') void accountAct('account.star', { repo, on: !starred }).then(ok => ok && r.reload())
    else if (v === 'watch') void watchRepo(repo, r.reload)
    else if (v === 'fork') forkRepo(repo)
    else navigate('github/search', { kind: 'code', q: `repo:${repo} ` })
  }} items={[
    { value: 'star', label: starred ? 'Unstar' : 'Star', icon: starred ? <StarOff size={14} /> : <Star size={14} />, disabled: !r.data },
    { value: 'watch', label: 'Notifications…', icon: <Bell size={14} />, hint: r.data && { all: 'All activity', ignore: 'Nothing', default: 'Only what concerns you' }[r.data.watching] },
    { value: 'fork', label: 'Fork…', icon: <GitFork size={14} /> },
    { value: 'search', label: 'Search its code', icon: <Search size={14} /> },
  ]} trigger={p => <IconButton small label={`More for ${repo}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
}
