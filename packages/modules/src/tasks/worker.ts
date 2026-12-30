import { execute } from '@devflow/core/actions/registry'
import { parseGitHubUrl } from '@devflow/core/github/repo'
import { captureParts } from '@devflow/core/model/capture'
import { openPage } from '@devflow/core/pages'
import { isOn } from '@devflow/core/modules/flags'
import type { WorkerPart } from '@devflow/core/modules/worker'

/** "Add to DevFlow" on any page: what is selected, a link, or the page itself, as a task in Unsorted. */
async function add(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  const url = info.menuItemId === 'link' ? info.linkUrl : info.pageUrl
  // Issues, PRs and repos have more to them than a title: ask where they go.
  if (url && isOn('github') && info.menuItemId !== 'selection' && parseGitHubUrl(url)) return openPage(`add?url=${encodeURIComponent(url)}`)
  // A selection longer than a title keeps all of its text as the description.
  const { title, description } = info.menuItemId === 'selection' ? captureParts(info.selectionText ?? '')
    : { title: ((info.menuItemId === 'link' ? info.linkUrl : tab?.title || info.pageUrl) ?? '').trim().replace(/\s+/g, ' '), description: undefined }
  if (!title) return
  await execute('task.capture', { title, ...(description ? { description } : {}), sourceUrl: url ?? null })
  return 'added'
}

export const tasksWorker: WorkerPart = {
  menu: [
    { module: 'tasks', id: 'selection', title: 'Add “%s” to DevFlow', contexts: ['selection'], chosen: add },
    { module: 'tasks', id: 'link', title: 'Add link to DevFlow', contexts: ['link'], chosen: add },
    { module: 'tasks', id: 'page', title: 'Add this page to DevFlow', contexts: ['page'], chosen: add },
  ],
}
