import type { Agent } from '@devflow/core/agent/tools'
import { ActionError, execute } from '@devflow/core/actions/registry'
import { sources } from '@devflow/core/local/sources'
import { applyEach, type Decision, type Failed, type Run } from './apply'
import { alone, look } from './auto'
import { canWrite, check, nameIn, tooBig, type Checked, type SourceChange } from './check'
import { whatChanged } from './words'

/* The changes of what listens, for an agent: what there is, and applying those that need no choice. */

/** `needs`: 'path' is applied only when it is named, 'person' never by an agent. */
interface Waiting { path: string; side: SourceChange['side']; what: string; needs?: 'path' | 'person' }
interface Applied { path: string; side: SourceChange['side']; what: string }

const isPlain = (c: SourceChange) => c.plain || canWrite(c)
const waiting = (c: SourceChange): Waiting =>
  ({ path: nameIn(c), side: c.side, what: whatChanged(c), ...(c.side === 'both' ? { needs: 'person' as const } : isPlain(c) ? {} : { needs: 'path' as const }) })
const done = (c: SourceChange): Applied =>
  ({ path: nameIn(c), side: c.side, what: c.side === 'out' ? 'Written to this computer' : c.disk === null ? 'Its doc is in Trash' : 'Taken into DevFlow' })
const told = (found: Checked, without: ReadonlySet<string> = new Set()) => {
  const big = [...found.big, ...found.changes.filter(tooBig).map(nameIn)]
  return { left: found.changes.filter(c => !tooBig(c) && !without.has(nameIn(c))).map(waiting), ...(big.length ? { over5MB: big } : {}) }
}

const gone = () => new ActionError('That doc or folder isn’t in this workspace, or is in Trash.', 'not_found')
async function linkOf(id: string) {
  const links = await sources.links(), link = links.find(l => l.link === id)
  if (!link) throw new ActionError('That doc or folder doesn’t listen to a file itself. file_sources lists those that do, and file_link links one.', 'not_found')
  return { link, links }
}

export async function changesOf(id: string) {
  const { link, links } = await linkOf(id), found = await look(link, links)
  if (!found) throw gone()
  return { path: link.path, ...told(found) }
}

/** `which`: every plain one, or those of these paths. One changed on both sides stays as it is. */
export async function applyChanges(id: string, which: 'all' | string[], agent: Agent) {
  const { link, links } = await linkOf(id)
  // Follows renamed files first, and does what the person chose to have done by itself.
  if (!await look(link, links)) throw gone()
  return alone(id, async () => {
    const found = await check(link, links, false)
    if (!found) throw gone()
    const named = which === 'all' ? null : new Set(which), chosen = found.changes.filter(c => c.side !== 'both' && !tooBig(c) && (named ? named.has(nameIn(c)) : isPlain(c)))
    let undo: string | null = null
    const run: Run = async (name, input) => {
      const r = await execute(name, input, { via: 'agent', actor: agent.name, session: agent.session })
      if (name === 'source.apply') undo = r.runId
      return r.result
    }
    const failed: Failed[] = await applyEach(found, chosen.map((change): Decision => ({ change, take: change.side === 'in' ? 'disk' : 'app' })), run)
    const not = new Set(failed.map(f => f.path)), there = new Set([...found.changes.map(nameIn), ...found.big])
    failed.push(...[...named ?? []].filter(p => !there.has(p)).map(path => ({ path, error: 'There is no change to apply at this path.' })))
    return {
      path: link.path, applied: chosen.filter(c => !not.has(nameIn(c))).map(done), ...(failed.length ? { failed } : {}), ...told(await check(link, links, false) ?? found, not),
      ...(undo ? { runId: undo } : {}),
    }
  })
}
