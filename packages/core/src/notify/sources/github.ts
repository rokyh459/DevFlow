import { db } from '../../database/db'
import { readAccountState, writeAccountState } from './account'
import { type GitHub } from '../../github/client'
import { github } from '../../github/token'
import { REASONS, toNotification } from '../../github/work'
import type { RestNotification } from '../../github/wire/work'
import { getAuth } from '../../session'
import { githubKind } from '../catalog'
import type { NotifyInput } from '../notify'

/*
 * The person's GitHub inbox, the same as the bell on github.com. Read only when it changed (If-Modified-Since) and
 * no more often than GitHub asks (X-Poll-Interval). The first read only remembers where the inbox stands.
 */

const STATE = 'notify:github'
interface State { lastModified: string | null; next: number; seen: string | null }

export async function githubInboxSource(client?: GitHub, now = Date.now()): Promise<NotifyInput[]> {
  const auth = await getAuth()
  if (!auth) return []
  const account = auth.login.toLowerCase()
  const s = await readAccountState<State>(STATE, account, { lastModified: null, next: 0, seen: null })
  if (now < s.next) return []
  const r = await (client ?? await github()).poll<RestNotification>('/notifications?per_page=50', s.lastModified)
  const items = r.items.map(toNotification)
  const newest = items.reduce((m, n) => (n.at > m ? n.at : m), s.seen ?? '')
  await writeAccountState(STATE, account, { lastModified: r.lastModified, next: now + r.interval * 1000, seen: s.seen ? newest : new Date(now).toISOString() } satisfies State)
  if (!s.seen || !r.changed) return []
  const projects = new Map((await db.projects.toArray()).filter(p => p.repo && !p.deletedAt).map(p => [p.repo!.toLowerCase(), p.id]))
  return items.filter(n => n.unread && n.at > s.seen!).reverse().map(n => {
    const projectId = projects.get(n.repo.toLowerCase()) ?? null
    const pull = n.type === 'PullRequest'
    return {
      kind: githubKind(n.reason), dedupeKey: `gh:${n.id}:${n.at}`, projectId, at: n.at, url: n.url,
      ref: n.number ? `${n.repo}#${n.number}`.toLowerCase() : null,
      route: projectId && n.number ? `projects/${projectId}?${pull ? 'pr' : 'issue'}=${n.number}` : null,
      title: n.title, body: `${REASONS[n.reason] ?? n.reason} · ${n.repo}${n.number ? ` #${n.number}` : ''}`,
    }
  })
}
