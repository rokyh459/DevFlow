import { z } from 'zod'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { secretSchema } from '@devflow/core/model/schemas/secrets'
import { liveRings, mergeRings, readRings, ringOf, ringSchema, type Rings } from '@devflow/core/secrets/rings'
import { getRings, RINGS_KEY } from '@devflow/core/secrets/store'

/*
 * What is written of Passwords. All of it comes here encrypted already: nothing in this file, or behind it, ever sees a
 * name or a password. Encrypting can't happen inside a database transaction, so each write says what it was made from
 * (`was`), and is refused when that has changed since.
 */
const { projectId, due, versions } = secretSchema.shape
const sealed = z.object({ id: z.string().min(1), versions, was: z.array(z.string()) })
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])
const MOVED = 'This changed somewhere else in the meantime.'

/** One new copy, with a key that is in use, and else only what was there. A page that didn't hear of a new master password must not go on with the old key. */
function current({ versions: [first, ...rest], was }: z.infer<typeof sealed>, rings: string[]) {
  if (!rings.includes(ringOf(first)) || !rest.every(v => was.includes(v))) throw new ActionError('The master password was changed. Unlock with the new one and save again.', 'conflict')
}
/** Those with a day in the open. */
export const dated = () => db.secrets.where('due').above('')
const inUse = async () => liveRings(await getRings()).map(r => r.id)

async function put(ctx: ActionContext, { id, versions, was }: z.infer<typeof sealed>, more: Record<string, unknown> = {}) {
  const now = await ctx.get('secret', id)
  if (!now) {
    if (was.length) throw new ActionError(MOVED, 'conflict')
    return ctx.create('secret', { ...more, versions }, id)
  }
  if (!same(now.versions, was)) throw new ActionError(MOVED, 'conflict')
  return ctx.update('secret', id, { ...more, versions })
}

defineAction({
  name: 'passwords.save', title: 'Save a password', internal: true, description: 'One entry, encrypted. `was`: the versions it was made from; none for a new one.',
  input: sealed.extend({ projectId, due }).strict(),
  async run(ctx, { projectId, due, ...entry }) {
    current(entry, await inUse())
    if (projectId) await ctx.need('project', projectId)
    const record = await put(ctx, entry, { projectId, due })
    return { result: { id: record.id }, summary: entry.was.length ? 'Changed a password' : 'Added a password' }
  },
})

defineAction({
  name: 'passwords.saveMany', title: 'Save passwords', internal: true, description: 'Several entries, encrypted, all or none.',
  input: z.object({ entries: z.array(sealed.extend({ projectId, due })).min(1).max(5000) }).strict(),
  async run(ctx, { entries }) {
    for (const id of new Set(entries.flatMap(e => e.projectId ?? []))) await ctx.need('project', id)
    const rings = await inUse()
    for (const { projectId, due, ...entry } of entries) { current(entry, rings); await put(ctx, entry, { projectId, due }) }
    return { summary: `Saved ${entries.length} password${entries.length === 1 ? '' : 's'}` }
  },
})

defineAction({
  name: 'passwords.due', title: 'Set when passwords end', internal: true, description: 'The next day to remind of, for entries that didn’t change. `was`: what it was made from.',
  input: z.object({ dates: z.array(z.object({ id: z.string(), due, was: due })).min(1).max(5000) }).strict(),
  async run(ctx, { dates }) {
    for (const { id, due, was } of dates) {
      const now = await ctx.get('secret', id)
      if (now && now.due === was) await ctx.update('secret', id, { due })
    }
    return { summary: 'Updated the reminders of passwords' }
  },
})

defineAction({
  name: 'passwords.undated', title: 'Forget when passwords end', internal: true, description: 'With reminders off no day stays readable. It needs no key, and takes what is in Trash too.',
  input: z.object({}).strict(),
  async run(ctx) {
    for (const s of await dated().toArray()) await ctx.put('secrets', s.id, { ...s, due: null, updatedAt: ctx.now, updatedBy: ctx.actor, via: ctx.via })
    return { summary: 'Updated the reminders of passwords' }
  },
})

const keys = (ctx: ActionContext, rings: Rings) => ctx.put('kv', RINGS_KEY, { key: RINGS_KEY, value: rings })

defineAction({
  name: 'passwords.keys', title: 'Set the master password', internal: true,
  description: 'A new keyring in place of those there are, with every entry encrypted again. `replaces`: the rings it was made from.',
  input: z.object({ id: z.string(), ring: ringSchema, replaces: z.array(z.string()), entries: z.array(sealed) }).strict(),
  async run(ctx, { id, ring, replaces, entries }) {
    const rings = await getRings(), live = liveRings(rings).map(r => r.id)
    // One this device didn't know of when the password was typed: it would be lost with what is sealed with it.
    if (!same([...replaces].sort(), live.sort())) throw new ActionError(MOVED, 'conflict')
    await keys(ctx, mergeRings(rings, { [id]: ring, ...Object.fromEntries(replaces.map(r => [r, 'gone' as const])) }))
    for (const { id: record, versions, was } of entries) {
      current({ id: record, versions, was }, [id])
      const now = await db.secrets.get(record)
      if (!now || !same(now.versions, was)) throw new ActionError(MOVED, 'conflict')
      // Also of what is in Trash, which ctx.update leaves alone.
      await ctx.put('secrets', record, { ...now, versions, updatedAt: ctx.now, updatedBy: ctx.actor, via: ctx.via })
    }
    return { summary: replaces.length ? 'Changed the master password' : 'Set a master password' }
  },
})

defineAction({
  name: 'passwords.forget', title: 'Delete all passwords', internal: true, destructive: true,
  description: 'Every entry and every key, also what is in Trash. For who can’t open them any more.',
  input: z.object({}).strict(),
  async run(ctx) {
    const ids = await db.secrets.toCollection().primaryKeys()
    for (const id of ids) await ctx.remove('secrets', id)
    await keys(ctx, readRings(Object.fromEntries(Object.keys(await getRings()).map(id => [id, 'gone']))))
    return { summary: 'Deleted all passwords' }
  },
})
