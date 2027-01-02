import { z } from 'zod'
import { envList } from '../../model/environments'
import { db } from '../../database/db'
import { ActionError, defineAction } from '../registry'
import { titleOf } from './shared'

/** Its own action: the list isn't a field agents or forms fill in. */
defineAction({
  name: 'project.environments', title: 'Change a project’s environments', internal: true, description: 'All of them, in order. One that stays keeps its id.',
  input: z.object({ id: z.string(), environments: envList.refine(list => list.some(e => !e.removed), 'A project has at least one environment') }).strict(),
  async run(ctx, { id, environments }) {
    const project = await ctx.need('project', id)
    const gone = (await db.places.where('projectId').equals(id).toArray()).find(p => !p.deletedAt && !environments.some(e => e.id === p.environment && !e.removed))
    if (gone) throw new ActionError(`“${gone.name}” runs in an environment you left out. Move or delete it first.`)
    return { result: await ctx.update('project', id, { environments }), summary: `Changed the environments of${titleOf('project', project)}` }
  },
})
