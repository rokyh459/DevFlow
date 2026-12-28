import type { NotifyInput } from '../../../core/notify/notify'
import { isDue, sources } from '../../../core/local/sources'
import { check, isFolder, signOf } from './check'

/** When each was last looked at. The worker comes by once a minute, a little sooner or later. */
const lookedAt = new Map<string, number>()
const EARLY = 30

/** Files that changed on this computer, or in DevFlow while the file is still the old one: one notice for each doc or folder. */
export async function sourcesSource(): Promise<NotifyInput[]> {
  // Without the helper nothing is known, and its own pages say so.
  const links = await sources.links().catch(() => [])
  const out: NotifyInput[] = []
  for (const link of links) {
    if (!isDue(link, lookedAt.get(link.link), EARLY)) continue
    // One that can't be read says so where it is shown, and doesn't keep the others from being looked at.
    const found = await check(link, links).catch(() => undefined)
    // Null: it is another workspace's, whose turn comes next.
    if (found !== null) lookedAt.set(link.link, Date.now())
    if (!found?.changes.length) continue
    const { record, changes } = found, title = isFolder(record) ? record.name : record.title
    out.push({
      kind: 'app.source_changed', dedupeKey: `source:${record.id}:${signOf(found)}`, projectId: record.projectId,
      route: isFolder(record) ? `projects/${record.projectId}/docs?folder=${record.id}` : record.projectId ? `projects/${record.projectId}/docs/${record.id}` : `inbox/docs/${record.id}`,
      title: changes.length === 1 ? `“${title}” has a change to apply` : `“${title}” has ${changes.length} changes to apply`,
      body: changes.length === 1 && !isFolder(record) ? 'Apply or decline it.' : changes.slice(0, 3).map(c => c.name).join(', '),
    })
  }
  return out
}

