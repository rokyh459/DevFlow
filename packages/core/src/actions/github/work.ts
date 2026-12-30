import { z } from 'zod'
import type { GitHub } from '../../github/client'
import { nodesOf, type Nodes } from '../../github/wire/graph'
import type { RestRepo } from '../../github/wire/repos'
import type { RestIssue, RestNotification, RestPull } from '../../github/wire/work'
import { ActionError } from '../registry'
import { define, repoName } from '../account'
import { text } from './kit'

/* Changes to what waits for the person: notifications, repos they watch or fork, and their boards. Registered by account.ts. */

const threadId = z.string().regex(/^\d+$/, 'A notification’s id is a number')
const node = z.string().regex(/^[\w=+/-]{4,200}$/, 'Give the id GitHub gave')

const ITEM = `query($id:ID!){node(id:$id){... on ProjectV2Item{id project{id title fields(first:50){nodes{... on ProjectV2FieldCommon{id name dataType}
  ... on ProjectV2SingleSelectField{options{id name}} ... on ProjectV2IterationField{configuration{iterations{id title}}}}}} content{... on Issue{title number} ... on PullRequest{title number} ... on DraftIssue{title}}}}}`
interface Choice { id: string; name?: string; title?: string }
interface FieldNode { id: string; name: string; dataType: string; options?: Choice[]; configuration?: { iterations?: Choice[] } }
interface ItemNode { project?: { id: string; title: string; fields: Nodes<FieldNode> }; content?: { title?: string } | null }
async function readItem(id: string, gh: GitHub) {
  const n = (await gh.graphql<{ node: ItemNode | null }>(ITEM, { id })).node
  if (!n?.project) throw new ActionError('That item isn’t on a board your account can see.', 'not_found')
  return { project: n.project, title: n.content?.title ? `“${n.content.title}”` : 'an item' }
}
const boardName = async (id: string, gh?: GitHub) => {
  if (!gh) return 'the board'
  const n = (await gh.graphql<{ node: { title?: string } | null }>('query($id:ID!){node(id:$id){... on ProjectV2{title}}}', { id })).node
  if (!n?.title) throw new ActionError('There is no such board, or your account can’t see it.', 'not_found')
  return `“${n.title}”`
}

export function registerWork() {
  define({
    name: 'account.notification.read', title: 'Mark notifications read', description: 'Mark notifications read by id; done: true also takes them out of the inbox.',
    input: z.object({ ids: z.array(threadId).min(1).max(50), done: z.boolean().default(false) }).strict(),
    async preview(i, gh) {
      const names = gh && await Promise.all(i.ids.slice(0, 10).map(id => gh.call<RestNotification>('GET', `/notifications/threads/${id}`, undefined, [404]).then(n => (n ? `${n.subject.title} (${n.repository.full_name})` : id))))
      return { title: `${i.done ? 'Finish' : 'Mark read'} ${i.ids.length === 1 ? 'a notification' : `${i.ids.length} notifications`}`, details: text('Which', names && [...names, ...(i.ids.length > 10 ? [`and ${i.ids.length - 10} more`] : [])].join('\n')) }
    },
    async run(i, gh) {
      for (const id of i.ids) await gh.call(i.done ? 'DELETE' : 'PATCH', `/notifications/threads/${id}`)
      return { result: {}, summary: i.ids.length === 1 ? (i.done ? 'Finished a notification' : 'Marked it read') : `${i.done ? 'Finished' : 'Marked'} ${i.ids.length} notifications${i.done ? '' : ' read'}` }
    },
  })
  define({
    name: 'account.notification.clear', title: 'Mark everything read', description: 'Mark every notification read, or every one of a repo. Always asks.',
    input: z.object({ repo: repoName.optional() }).strict(), always: () => true,
    preview: i => ({ title: i.repo ? `Mark every notification of ${i.repo} read` : 'Mark every notification read', details: [] }),
    async run(i, gh) {
      await gh.call('PUT', i.repo ? `/repos/${i.repo}/notifications` : '/notifications', { last_read_at: new Date().toISOString(), ...(i.repo ? {} : { read: true }) })
      return { result: {}, summary: 'Marked everything read' }
    },
  })
  define({
    name: 'account.notification.mute', title: 'Mute a conversation', description: 'No more notifications of one thread, until the person is mentioned.',
    input: z.object({ id: threadId }).strict(),
    async preview(i, gh) { const n = gh && await gh.call<RestNotification>('GET', `/notifications/threads/${i.id}`); return { title: 'Mute a conversation', details: text('Which', n && `${n.subject.title} (${n.repository.full_name})`) } },
    // Ignored, as GitHub's "Unsubscribe" does; finished, so it leaves the inbox too.
    async run(i, gh) { await gh.call('PUT', `/notifications/threads/${i.id}/subscription`, { ignored: true }); await gh.call('DELETE', `/notifications/threads/${i.id}`); return { result: {}, summary: 'Muted the conversation' } },
  })

  define({
    name: 'account.watch', title: 'Watch a repo', description: 'What the person hears of a repo: all activity, default (only what concerns them), or ignore.',
    input: z.object({ repo: repoName, watching: z.enum(['all', 'default', 'ignore']) }).strict(),
    preview: i => ({ title: { all: `Watch all activity of ${i.repo}`, default: `Stop watching ${i.repo}`, ignore: `Ignore ${i.repo}` }[i.watching], details: [] }),
    async run(i, gh) {
      const at = `/repos/${i.repo}/subscription`
      if (i.watching === 'default') await gh.call('DELETE', at); else await gh.call('PUT', at, { subscribed: i.watching === 'all', ignored: i.watching === 'ignore' })
      return { result: {}, summary: { all: `Watching ${i.repo}`, default: `${i.repo} only tells you what concerns you`, ignore: `Ignoring ${i.repo}` }[i.watching] }
    },
  })
  define({
    name: 'account.fork', title: 'Fork a repo', description: 'Copy a repo to the person’s account. Always asks.',
    input: z.object({ repo: repoName, name: z.string().regex(/^[\w.-]{1,100}$/).optional(), defaultBranchOnly: z.boolean().default(true) }).strict(), always: () => true,
    preview: i => ({ title: `Fork ${i.repo} to your account`, details: [...text('Name', i.name), ...text('Branches', i.defaultBranchOnly ? 'Only the default branch' : 'All of them')] }),
    async run(i, gh) {
      const r = (await gh.call<RestRepo>('POST', `/repos/${i.repo}/forks`, { ...(i.name ? { name: i.name } : {}), default_branch_only: i.defaultBranchOnly }))!
      return { result: { repo: r.full_name, url: r.html_url }, summary: `Forked ${i.repo} to ${r.full_name}` }
    },
  })

  define({
    name: 'account.board.create', title: 'Create a board', description: 'Create a GitHub Projects board on the person’s account. Always asks.',
    input: z.object({ title: z.string().trim().min(1).max(200) }).strict(), always: () => true,
    preview: i => ({ title: `Create the board ${i.title}`, details: [] }),
    async run(i, gh) {
      const me = (await gh.graphql<{ viewer: { id: string } }>('query{viewer{id}}', {})).viewer
      const b = (await gh.graphql<{ createProjectV2: { projectV2: { id: string; url: string } } }>('mutation($owner:ID!,$title:String!){createProjectV2(input:{ownerId:$owner,title:$title}){projectV2{id url}}}', { owner: me.id, title: i.title })).createProjectV2.projectV2
      return { result: b, summary: `Created the board ${i.title}` }
    },
  })
  define({
    name: 'account.board.edit', title: 'Change a board', description: 'Rename a board, change its description, close it or open it again. Always asks.',
    input: z.object({ board: node, title: z.string().trim().min(1).max(200).optional(), about: z.string().max(300).optional(), closed: z.boolean().optional() }).strict(), always: () => true,
    async preview(i, gh) {
      if (i.title === undefined && i.about === undefined && i.closed === undefined) throw new ActionError('Say what to change.')
      return { title: `Change ${await boardName(i.board, gh)}`, details: [...text('Title', i.title), ...(i.about === undefined ? [] : [{ label: 'Description', text: i.about || 'Removed' }]), ...(i.closed === undefined ? [] : [{ label: 'State', text: i.closed ? 'Closed' : 'Open' }])] }
    },
    async run(i, gh) {
      await gh.graphql('mutation($input:UpdateProjectV2Input!){updateProjectV2(input:$input){projectV2{id}}}', { input: { projectId: i.board, ...(i.title !== undefined ? { title: i.title } : {}), ...(i.about !== undefined ? { shortDescription: i.about } : {}), ...(i.closed !== undefined ? { closed: i.closed } : {}) } })
      return { result: {}, summary: i.closed ? 'Closed the board' : 'Changed the board' }
    },
  })
  define({
    name: 'account.board.add', title: 'Add to a board', description: 'Put an issue or pull request (repo and number) on a board, or a draft with only a title and text.',
    input: z.object({ board: node, repo: repoName.optional(), number: z.number().int().positive().optional(), title: z.string().trim().min(1).max(256).optional(), body: z.string().optional() }).strict(),
    async preview(i, gh) {
      if (!(i.repo && i.number) && !i.title) throw new ActionError('Give a repo and number, or a title for a draft.')
      return { title: `Add ${i.number ? `${i.repo}#${i.number}` : `the draft “${i.title}”`} to ${await boardName(i.board, gh)}`, details: text('Text', i.body) }
    },
    async run(i, gh) {
      if (i.repo && i.number) {
        const it = (await gh.call<RestIssue>('GET', `/repos/${i.repo}/issues/${i.number}`))!
        // An issue's own node id also stands for its pull request only when GitHub says which it is.
        const content = it.pull_request ? (await gh.call<RestPull>('GET', `/repos/${i.repo}/pulls/${i.number}`))!.node_id : it.node_id
        const r = await gh.graphql<{ addProjectV2ItemById: { item: { id: string } } }>('mutation($board:ID!,$content:ID!){addProjectV2ItemById(input:{projectId:$board,contentId:$content}){item{id}}}', { board: i.board, content })
        return { result: { item: r.addProjectV2ItemById.item.id }, summary: `Added ${i.repo}#${i.number} to the board` }
      }
      const r = await gh.graphql<{ addProjectV2DraftIssue: { projectItem: { id: string } } }>('mutation($board:ID!,$title:String!,$body:String){addProjectV2DraftIssue(input:{projectId:$board,title:$title,body:$body}){projectItem{id}}}', { board: i.board, title: i.title, body: i.body ?? '' })
      return { result: { item: r.addProjectV2DraftIssue.projectItem.id }, summary: `Added “${i.title}” to the board` }
    },
  })
  define({
    name: 'account.board.set', title: 'Move a board item', description: 'Set one field of a board item by name, e.g. field Status, value Done. A choice or iteration goes by its name, a date is YYYY-MM-DD, null clears it.',
    input: z.object({ item: node, field: z.string().default('Status'), value: z.string().nullable() }).strict(),
    async preview(i, gh) {
      const it = gh && await readItem(i.item, gh)
      return { title: `${i.value === null ? `Clear ${i.field}` : `Set ${i.field} to ${i.value}`} for ${it?.title ?? 'an item'}`, details: text('Board', it?.project.title) }
    },
    async run(i, gh) {
      const { project } = await readItem(i.item, gh), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
      const fields = nodesOf(project.fields).filter(f => f.name), f = fields.find(f => same(f.name, i.field))
      if (!f) throw new ActionError(`The board has no field “${i.field}”. It has: ${fields.map(f => f.name).join(', ')}.`)
      const at = { projectId: project.id, itemId: i.item, fieldId: f.id }
      if (i.value === null) await gh.graphql('mutation($input:ClearProjectV2ItemFieldValueInput!){clearProjectV2ItemFieldValue(input:$input){projectV2Item{id}}}', { input: at })
      else {
        const options: Choice[] = f.options ?? f.configuration?.iterations ?? []
        const chosen = options.find(o => same(o.name ?? o.title!, i.value!))
        if (['SINGLE_SELECT', 'ITERATION'].includes(f.dataType) && !chosen) throw new ActionError(`${f.name} has no “${i.value}”. It has: ${options.map(o => o.name ?? o.title).join(', ')}.`)
        if (f.dataType === 'NUMBER' && !Number.isFinite(Number(i.value))) throw new ActionError(`${f.name} is a number.`)
        const value = { SINGLE_SELECT: () => ({ singleSelectOptionId: chosen!.id }), ITERATION: () => ({ iterationId: chosen!.id }), NUMBER: () => ({ number: Number(i.value) }), DATE: () => ({ date: i.value }), TEXT: () => ({ text: i.value }) }[f.dataType]
        if (!value) throw new ActionError(`${f.name} comes from the issue itself: change it there.`)
        await gh.graphql('mutation($input:UpdateProjectV2ItemFieldValueInput!){updateProjectV2ItemFieldValue(input:$input){projectV2Item{id}}}', { input: { ...at, value: value() } })
      }
      return { result: {}, summary: i.value === null ? `Cleared ${f.name}` : `Moved to ${i.value}` }
    },
  })
  define({
    name: 'account.board.remove', title: 'Take an item off a board', description: 'Take an item off its board. An issue or pull request itself stays; a draft is gone. Always asks.',
    input: z.object({ item: node }).strict(), always: () => true,
    async preview(i, gh) { const it = gh && await readItem(i.item, gh); return { title: `Take ${it?.title ?? 'an item'} off the board`, details: text('Board', it?.project.title) } },
    async run(i, gh) {
      const { project } = await readItem(i.item, gh)
      await gh.graphql('mutation($board:ID!,$item:ID!){deleteProjectV2Item(input:{projectId:$board,itemId:$item}){deletedItemId}}', { board: project.id, item: i.item })
      return { result: {}, summary: 'Took it off the board' }
    },
  })
}
