import { z } from 'zod'
import { COMMAND } from '../shortcuts/commands'
import { overridesOf, toStore } from '../shortcuts/bindings'
import { isKeys, refusal } from '../shortcuts/keys'
import { getShortcuts, SHORTCUTS_KEY, type ShortcutPrefs } from '../shortcuts/prefs'
import { ActionError, defineAction } from './registry'

/** The person's own shortcuts. Only they change them: an agent that did would move keys under their hands. */
defineAction({
  name: 'shortcuts.set', title: 'Change shortcuts', internal: true, description: 'Every command with keys other than the ones it came with, and those keys. One left out goes back to its own.',
  input: z.object({ keys: z.record(z.string(), z.array(z.string().refine(isKeys, 'Not a shortcut')).max(4)) }).strict(),
  async run(ctx, { keys }) {
    const before = await getShortcuts(), was = overridesOf(before.keys)
    for (const [id, list] of Object.entries(keys)) for (const k of list) {
      const no = COMMAND.has(id) && !was[id]?.includes(k) && refusal(k)
      if (no) throw new ActionError(no)
    }
    const value: ShortcutPrefs = { keys: toStore(before.keys, keys), at: ctx.now }
    await ctx.put('kv', SHORTCUTS_KEY, { key: SHORTCUTS_KEY, value })
    return { result: value, summary: Object.keys(keys).length ? 'Changed the keyboard shortcuts' : 'Put the keyboard shortcuts back to how they came' }
  },
})
