import { z } from 'zod'
import { ActionError, defineAction } from '@devflow/core/actions/registry'
import { MODULE } from '@devflow/core/modules/catalog'
import { getChoices, MODULES_KEY } from '@devflow/core/modules/flags'

/** Only the person turns modules on and off: an agent that did would take pages away from under them. */
defineAction({
  name: 'modules.set', title: 'Turn modules on or off', internal: true, description: 'Modules and parts by id, each on (true) or off (false).',
  input: z.object({ choices: z.record(z.string(), z.boolean()) }).strict(),
  async run(ctx, { choices }) {
    for (const id of Object.keys(choices)) if (!MODULE.has(id)) throw new ActionError(`There is no module “${id}”.`)
    const was = await getChoices(), next = { ...was, ...choices }
    const changed = Object.keys(choices).filter(id => (was[id] ?? true) !== choices[id]).map(id => MODULE.get(id)!)
    if (changed.length) await ctx.put('kv', MODULES_KEY, { key: MODULES_KEY, value: { choices: next } })
    const [first] = changed
    return { summary: !first ? 'Nothing changed' : changed.length > 1 ? `Changed ${changed.length} modules` : `Turned ${choices[first.id] ? 'on' : 'off'} ${first.label}` }
  },
})
