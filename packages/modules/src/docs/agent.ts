import { z } from 'zod'
import { ActionError } from '@devflow/core/actions/registry'
import type { ToolKit } from '@devflow/core/agent/kit'
import { autoOf, everyOf, getUsual, goneOf, LISTEN_EVERY, setUsual, sources, WHEN_GONE } from '@devflow/core/local/sources'
import { isFolder, recordOf } from './sources/check'

/* Docs that listen to files, for agents: how often each is checked and whether changes are applied. Never what is in a file, and nothing is linked here. */

const every = z.number().refine(n => (LISTEN_EVERY as readonly number[]).includes(n), `Use one of ${LISTEN_EVERY.join(', ')}`)
const input = z.object({
  id: z.string().optional().describe('Without it: the defaults'),
  every: every.nullable().optional().describe(`Seconds between checks: ${LISTEN_EVERY.join(', ')} (0: only when the person asks). null: the default again`),
  autoApply: z.boolean().nullable().optional().describe('Take in changes without asking'),
  onDelete: z.enum(WHEN_GONE).nullable().optional(),
}).strict()

async function list() {
  const [links, usual] = await Promise.all([sources.links(), getUsual()])
  const all = await Promise.all(links.map(async l => {
    const r = await recordOf(l.link)
    return r && {
      id: l.link, title: isFolder(r) ? r.name : r.title, kind: l.kind, path: l.path, every: everyOf(l), autoApply: autoOf(l), onDelete: goneOf(l),
      own: [...(l.every === undefined ? [] : ['every']), ...(l.auto === undefined ? [] : ['autoApply']), ...(l.gone === undefined ? [] : ['onDelete'])],
    }
  }))
  return { defaults: { every: usual.every, autoApply: usual.auto, onDelete: usual.gone }, sources: all.filter(x => x !== null) }
}

async function change({ id, every, autoApply, onDelete }: z.infer<typeof input>) {
  if (!id) {
    if (every === null || autoApply === null || onDelete === null) throw new ActionError('The defaults need a value. null is for a doc or folder (id).')
    await setUsual({ ...(every === undefined ? {} : { every }), ...(autoApply === undefined ? {} : { auto: autoApply }), ...(onDelete === undefined ? {} : { gone: onDelete }) })
    return
  }
  // Another workspace's is as good as not there.
  const there = await recordOf(id) && (await sources.links()).some(l => l.link === id)
  if (!there) throw new ActionError('That doc or folder doesn’t listen to a file itself. Call this without input for those that do.')
  if (every !== undefined) await sources.every(id, every)
  if (autoApply !== undefined) await sources.auto(id, autoApply)
  if (onDelete !== undefined) await sources.gone(id, onDelete)
}

export const addSourceTools = ({ add }: ToolKit) => add(
  'file_sources', 'Docs that listen to files',
  'Docs and folders that listen to files on this computer. Without input: lists them and the defaults. `every`, `autoApply`, `onDelete`: set for one (id) or as defaults.',
  input, { idempotentHint: true, openWorldHint: false },
  async i => {
    if (i.every === undefined && i.autoApply === undefined && i.onDelete === undefined) {
      const all = await list()
      return i.id ? { ...all, sources: all.sources.filter(s => s.id === i.id) } : all
    }
    await change(i)
    return { ok: true }
  },
)
