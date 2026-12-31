import { z } from 'zod'
import { googleRefSchema, linkSchema, type GoogleRef } from '../../model/schemas'
import { ActionError, defineAction } from '../registry'
import { quoted, titleOf } from './shared'

defineAction({
  name: 'task.unlink',
  title: 'Remove a GitHub link',
  description: 'Remove a link between a task and something on GitHub. Nothing on GitHub changes.',
  input: z.object({ id: z.string(), link: linkSchema }).strict(),
  async run(ctx, { id, link }) {
    const task = await ctx.need('task', id)
    const record = await ctx.update('task', id, { links: task.links.filter(l => !sameLink(l, link)) })
    return { result: record, summary: `Removed the link from${quoted(task.title)} to ${linkLabel(link)}` }
  },
})

const REF_NAME = { mail: 'an email', event: 'an event', file: 'a Drive file' } as const
export const sameRef = (a: Pick<GoogleRef, 'kind' | 'id'>, b: Pick<GoogleRef, 'kind' | 'id'>) => a.kind === b.kind && a.id === b.id
const LINKS_GOOGLE = {
  task: { what: 'a task', also: '' },
  note: { what: 'a note', also: ' Notes taken in a meeting or about an email carry it, so the event or email shows them.' },
  project: { what: 'a project', also: ' A conversation or event can be in several projects; each shows it among its mail or meetings.' },
} as const
for (const type of ['task', 'note', 'project'] as const) {
  const { what, also } = LINKS_GOOGLE[type]
  defineAction({
    name: `${type}.google.link`,
    title: `Link ${what} to Google`,
    description: `Link ${what} to a Gmail conversation (threadId), a Calendar event (eventId with calendarId) or a Drive file (fileId). The title is kept with the link so it reads well anywhere; nothing in Google changes.${also}`,
    input: z.object({ id: z.string(), ref: googleRefSchema }).strict(),
    async run(ctx, { id, ref }) {
      const record = await ctx.need(type, id) as { google?: GoogleRef[] }
      const name = titleOf(type, record as never)
      if (ref.kind === 'event' && !ref.calendarId) throw new ActionError('An event needs its calendarId.')
      const list = record.google ?? []
      if (list.some(r => sameRef(r, ref))) return { result: record, summary: 'Already linked' }
      const next = await ctx.update(type, id, { google: [...list, ref] } as never)
      return { result: next, summary: `Linked${name} to ${REF_NAME[ref.kind]}${quoted(ref.title)}` }
    },
  })
  defineAction({
    name: `${type}.google.unlink`,
    title: 'Remove a Google link',
    description: `Remove a link between ${what} and a Gmail conversation, event or Drive file. Nothing in Google changes.`,
    input: z.object({ id: z.string(), ref: googleRefSchema.pick({ kind: true, id: true }) }).strict(),
    async run(ctx, { id, ref }) {
      const record = await ctx.need(type, id) as { google?: GoogleRef[] }
      const list = record.google ?? []
      const gone = list.find(r => sameRef(r, ref))
      const next = await ctx.update(type, id, { google: list.filter(r => !sameRef(r, ref)) } as never)
      return { result: next, summary: `Removed the link from${titleOf(type, record as never)} to ${REF_NAME[ref.kind]}${gone ? quoted(gone.title) : ''}` }
    },
  })
}

export const sameLink = (a: TaskLinkLike, b: TaskLinkLike) => a.kind === b.kind && a.ref === b.ref && a.repo.toLowerCase() === b.repo.toLowerCase()
type TaskLinkLike = z.infer<typeof linkSchema>
export const linkLabel = (l: TaskLinkLike) =>
  l.kind === 'branch' ? l.ref : l.kind === 'commit' ? l.ref.slice(0, 7) : `${l.kind === 'pr' ? 'PR' : 'issue'} #${l.ref}`
