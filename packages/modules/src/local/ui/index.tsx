import { FolderGit2, GitBranch } from 'lucide-react'
import type { UiPart } from '@devflow/kit/registry/parts'

const actions = () => import('./actions')

export const localUi: UiPart = {
  projectTabs: [{ module: 'local', path: 'folder', load: () => import('./ProjectFolder').then(m => m.ProjectFolder) }],
  projectFolder: [{
    module: 'local', load: () => import('./NewFolder').then(m => m.NewFolder),
    check: path => import('@devflow/core/local/client').then(m => m.local.browse(path)), link: (project, path) => actions().then(m => m.linkNew(project, path)),
  }],
  folderActions: [
    { module: 'local', value: 'local-branch', label: 'Start its branch in the folder', icon: GitBranch, run: (...at) => actions().then(m => m.branchInFolder(...at)) },
    { module: 'local', value: 'local-worktree', label: 'Start it in a worktree', icon: FolderGit2, run: (...at) => actions().then(m => m.worktreeInFolder(...at)) },
  ],
}
