import { shared } from '@devflow/core/database/shared'
import { markRead, type NotifyInput } from '@devflow/core/notify/notify'
import { isDue, sources } from '@devflow/core/local/sources'
import type { WorkerPart } from '@devflow/core/modules/worker'
import { look } from './sources/auto'
import { isFolder, signOf } from './sources/check'

/** When each was last looked at. The worker comes by once a minute, a little sooner or later. */
const lookedAt = new Map<string, number>()
const EARLY = 30

const refOf = (link: string) => `source:${link}`
/** What was told about those with nothing left to decide is done: off the bell's count, and its popup goes. */
async function settled(links: string[]) {
  const refs = new Set(links.map(refOf))
  const rows = await shared.notifications.where('read').equals(0).filter(n => n.kind === 'app.source_changed' && refs.has(n.ref ?? '')).toArray()
  if (rows.length) await markRead(rows.map(r => r.id))
}

/** Files that changed on this computer, or in DevFlow while the file is still the old one: one notice for each doc or folder. */
async function changed(): Promise<NotifyInput[]> {
  // Without the helper nothing is known, and its own pages say so.
  const links = await sources.links().catch(() => [])
  const out: NotifyInput[] = [], clean: string[] = []
  const due = links.filter(l => isDue(l, lookedAt.get(l.link), EARLY)), stamps = await sources.stamps(due.map(l => l.link))
  for (const link of due) {
    // One that can't be read says so where it is shown, and doesn't keep the others from being looked at.
    const found = await look(link, links, stamps[link.link]).catch(() => undefined)
    // Null: it is another workspace's, whose turn comes next.
    if (found !== null) lookedAt.set(link.link, Date.now())
    if (found && !found.changes.length) clean.push(link.link)
    if (!found?.changes.length) continue
    const { record, changes } = found, title = isFolder(record) ? record.name : record.title
    out.push({
      kind: 'app.source_changed', dedupeKey: `source:${record.id}:${signOf(found)}`, projectId: record.projectId,
      // One popup for a file that is saved again and again.
      ref: refOf(record.id),
      route: isFolder(record) ? `projects/${record.projectId}/docs?folder=${record.id}` : record.projectId ? `projects/${record.projectId}/docs/${record.id}` : `inbox/docs/${record.id}`,
      title: changes.length === 1 ? `“${title}” has a change to apply` : `“${title}” has ${changes.length} changes to apply`,
      body: changes.length === 1 && !isFolder(record) ? 'Apply or decline it.' : changes.slice(0, 3).map(c => c.name).join(', '),
    })
  }
  if (clean.length) await settled(clean)
  return out
}

export const docsWorker: WorkerPart = { notices: [{ module: 'docs.sources', name: 'files docs listen to', now: changed, ahead: async () => [] }] }
