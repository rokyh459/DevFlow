import { useEffect, useState } from 'react'
import { GitBranch, Plus } from 'lucide-react'
import { folderName, local, type LocalBranch, type LocalGit } from '@devflow/core/local/client'
import { ago } from '@devflow/kit/data/format'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { useUi } from '@devflow/kit/data/state'
import { Dropdown } from '@devflow/ui'
import { failed } from './actions'

/** No branch can be called this. */
const NEW = '..new'

/** The branch the folder is on, and the others to go to. `reload` reads the folder again; without it this is only its shape. */
export function Branch({ folder, git, reload }: { folder: string; git: LocalGit; reload?: () => void }) {
  const [list, setList] = useState<LocalBranch[]>([]), [busy, setBusy] = useState(false), on = !!reload
  // Read again with the folder: a branch may be made or deleted in a terminal.
  useEffect(() => {
    if (!on) return
    let live = true
    void local.branches(folder).then(all => { if (live) setList(all) }, () => {})
    return () => { live = false }
  }, [folder, git, on])
  const say = (branch: string) => { useUi.getState().toast({ text: `${folderName(folder)} is on ${branch}` }); reload?.() }
  const make = () => openForm({
    title: 'New branch', icon: <GitBranch size={16} />, submitLabel: 'Create branch', description: `From ${git.branch ?? 'this commit'}, with your uncommitted changes.`,
    fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'fix-login' }],
    onSubmit: async v => {
      const name = v.name.replace(/\s+/g, '-')
      if (list.some(b => b.name === name)) return `There is a branch ${name} already.`
      say((await local.branch(folder, name)).branch)
    },
  })
  const go = async (name: string | null) => {
    if (name === NEW) return make()
    if (!name || name === git.branch) return
    setBusy(true)
    try { say((await local.switch(folder, name)).branch) } catch (e) { failed(e) } finally { setBusy(false) }
  }
  // One without a commit yet is in no list.
  const here = list.filter(b => !b.remote), away = list.filter(b => b.remote), current = git.branch && !here.some(b => b.name === git.branch) ? [{ value: git.branch, label: git.branch }] : []
  const option = (b: LocalBranch) => ({ value: b.name, label: b.name, description: b.at ? `Open in ${folderName(b.at)}` : ago(b.date), disabled: !!b.at, group: b.remote ? 'Not on this computer yet' : away.length ? 'On this computer' : undefined })
  return <Dropdown size="s" variant="ghost" className="folder-branch" label="Branch" icon={<GitBranch size={13} />} disabled={!on || busy} searchPlaceholder="Find a branch" placeholder={git.head?.slice(0, 7) ?? 'No branch'} value={git.branch} onChange={v => void go(v)}
    options={[...current, ...here.map(option), ...away.map(option), { value: NEW, label: 'New branch…', icon: <Plus size={14} />, divided: true }]} />
}
