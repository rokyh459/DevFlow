import { FakeGitHub } from '../fakeGitHub'
import type { Answer } from './types'
import { repoDetails } from './details'

/** GraphQL: discussions, project boards, the person, and what changes a pull request. Then a repo’s details. */
export function graphql(hub: FakeGitHub, { query, variables }: any): Answer {
  const data = (d: any) => ({ status: 200, body: { data: d } })
  if (/AutoMerge\(/.test(query)) { for (const r of hub.repos.values()) if (/enable/.test(query)) hub.more(r.name).autoMerge[variables.id] = variables.method; else delete hub.more(r.name).autoMerge[variables.id]; return data({ ok: {} }) }
  // Discussions
  const said = (list: any[]) => list.map(c => ({ createdAt: hub.now(), isAnswer: false, viewerCanMarkAsAnswer: true, author: { login: hub.login }, ...c, replies: { nodes: (c.replies ?? []).map((r: any) => ({ createdAt: hub.now(), author: { login: hub.login }, ...r })) } }))
  const every = Object.values(hub.extra).flatMap(e => e.discussions)
  if (/discussions\(first|discussion\(number/.test(query)) {
    const e = hub.more(`${variables.owner}/${variables.name}`)
    const full = (d: any) => ({ id: `D_${d.number}`, closed: false, isAnswered: d.thread.some((c: any) => c.isAnswer), upvoteCount: 0, url: '', updatedAt: hub.now(), createdAt: hub.now(), author: { login: hub.login }, ...d, category: { name: d.category, isAnswerable: d.category === 'Q&A' }, comments: { totalCount: d.thread.length }, thread: { nodes: said(d.thread) } })
    if (variables.number) { const d = e.discussions.find(d => d.number === variables.number); return data({ repository: { discussion: d ? full(d) : null } }) }
    return data({ repository: { id: 'R_1', hasDiscussionsEnabled: true, discussionCategories: { nodes: ['General', 'Q&A'].map(name => ({ id: `C_${name}`, name, isAnswerable: name === 'Q&A' })) }, discussions: { pageInfo: { hasNextPage: false }, nodes: e.discussions.map(full) } } })
  }
  if (/environments\(first/.test(query)) {
    const of = hub.deployments[`${variables.owner}/${variables.name}`] ?? {}
    const node = (d: (typeof of)[string][number]) => ({
      databaseId: d.id, state: d.state, createdAt: d.at, commitOid: d.sha, creator: { login: d.by ?? 'vercel' },
      latestStatus: { state: d.state, environmentUrl: d.site ?? null, logUrl: d.log ?? null },
      ref: d.tag ? { name: d.tag, prefix: 'refs/tags/' } : d.ref ? { name: d.ref, prefix: 'refs/heads/' } : null,
    })
    const asked = Object.keys(variables).filter(k => /^e\d+$/.test(k)).map(k => [`d${k.slice(1)}`, { nodes: (of[variables[k][0]] ?? []).map(node) }])
    return data({ repository: { environments: { nodes: Object.keys(of).map(name => ({ name })) }, ...Object.fromEntries(asked) } })
  }
  if (/createDiscussion\(/.test(query)) { const i = variables.input, e = Object.values(hub.extra).at(-1)!; const d = { number: 100 + every.length, title: i.title, body: i.body, category: i.categoryId.slice(2), thread: [] }; e.discussions.unshift(d); return data({ createDiscussion: { discussion: { number: d.number, url: '' } } }) }
  if (/addDiscussionComment\(/.test(query)) {
    const i = variables.input, d = every.find(d => `D_${d.number}` === i.discussionId), c = { id: `DC_${++hub.n}`, body: i.body }
    if (i.replyToId) (d.thread.find((c: any) => c.id === i.replyToId).replies ??= []).push(c); else d.thread.push(c)
    return data({ addDiscussionComment: { comment: { id: c.id, url: '' } } })
  }
  if (/arkDiscussionCommentAsAnswer/.test(query)) { for (const c of every.flatMap(d => d.thread)) if (c.id === variables.id) c.isAnswer = /\{mark/.test(query); return data({ ok: {} }) }
  if (/(close|reopen)Discussion\(/.test(query)) { every.find(d => `D_${d.number}` === variables.id).closed = /closeDiscussion/.test(query); return data({ ok: {} }) }
  // Boards: one field with choices, one with text.
  const fields = { nodes: [{ id: 'F_title', name: 'Title', dataType: 'TITLE' }, { id: 'F_status', name: 'Status', dataType: 'SINGLE_SELECT', options: ['Todo', 'In Progress', 'Done'].map(name => ({ id: `O_${name}`, name, color: 'GRAY' })) }, { id: 'F_note', name: 'Note', dataType: 'TEXT' }] }
  const itemOf = (id: string) => Object.entries(hub.boards).flatMap(([b, v]) => v.items.map(i => ({ b, i }))).find(x => x.i.id === id)
  if (/ProjectV2Item\{id project/.test(query)) { const x = itemOf(variables.id); return data({ node: x ? { id: x.i.id, project: { id: x.b, title: hub.boards[x.b].title, fields }, content: { title: x.i.title } } : null }) }
  if (/\.\.\. on ProjectV2\{/.test(query)) {
    const b = hub.boards[variables.id]
    return data({ node: b ? { id: variables.id, title: b.title, url: '', closed: false, viewerCanUpdate: true, fields, items: { totalCount: b.items.length, pageInfo: { hasNextPage: false }, nodes: b.items.map(i => ({ id: i.id, isArchived: false,
      content: i.repo ? { __typename: 'Issue', title: i.title, number: i.number, url: `https://github.com/${i.repo}/issues/${i.number}`, state: 'OPEN', repository: { nameWithOwner: i.repo }, assignees: { nodes: [] } } : { __typename: 'DraftIssue', title: i.title },
      fieldValues: { nodes: [...(i.status ? [{ name: i.status, field: { name: 'Status' } }] : []), ...(i.note ? [{ text: i.note, field: { name: 'Note' } }] : [])] } })) } } : null })
  }
  if (/updateProjectV2ItemFieldValue|clearProjectV2ItemFieldValue/.test(query)) { const i = variables.input, it = itemOf(i.itemId)!.i; if (i.fieldId === 'F_status') it.status = i.value?.singleSelectOptionId.slice(2); else it.note = i.value?.text; return data({ ok: {} }) }
  if (/addProjectV2DraftIssue|addProjectV2ItemById/.test(query)) {
    const id = `PVTI_${++hub.n}`
    hub.boards[variables.board].items.push({ id, ...(variables.title ? { title: variables.title } : { title: `#${variables.content}`, repo: 'octo/app', number: 1 }) })
    return data({ addProjectV2DraftIssue: { projectItem: { id } }, addProjectV2ItemById: { item: { id } } })
  }
  if (/deleteProjectV2Item/.test(query)) { const b = hub.boards[variables.board]; b.items = b.items.filter(i => i.id !== variables.item); return data({ ok: {} }) }
  if (/viewer\{id\}/.test(query)) return data({ viewer: { id: 'U_1' } })
  if (/createProjectV2\(/.test(query)) { const id = `PVT_${++hub.n}`; hub.boards[id] = { title: variables.title, items: [] }; hub.me.boards.push({ id, number: 1, title: variables.title, url: '', closed: false, public: false, updatedAt: hub.now(), items: { totalCount: 0 } }); return data({ createProjectV2: { projectV2: { id, url: '' } } }) }
  if (/updateProjectV2\(/.test(query)) { const i = variables.input; if (i.title) hub.boards[i.projectId].title = i.title; return data({ ok: {} }) }
  if (/changeUserStatus/.test(query)) { const i = variables.input; hub.me.status = i.emoji || i.message || i.limitedAvailability ? { emoji: i.emoji, emojiHTML: `<div>${i.emoji ?? ''}</div>`, message: i.message, indicatesLimitedAvailability: i.limitedAvailability, expiresAt: i.expiresAt } : null; return { status: 200, body: { data: { changeUserStatus: { status: hub.me.status } } } } }
  if (/viewer\{status/.test(query)) return { status: 200, body: { data: { viewer: { status: hub.me.status } } } }
  if (/viewer\{projectsV2/.test(query)) return { status: 200, body: { data: { viewer: { projectsV2: { nodes: hub.me.boards } } } } }
  if (/viewer\{pronouns/.test(query)) return { status: 200, body: { data: { viewer: { pronouns: '', starredRepositories: { totalCount: hub.me.starred.size }, pinnedItems: { nodes: hub.me.pins } } } } }
  if (/resolveReviewThread|unresolveReviewThread/.test(query)) {
    hub.resolved[variables.id] = !/unresolve/.test(query)
    return { status: 200, body: { data: { ok: { thread: { isResolved: hub.resolved[variables.id] } } } } }
  }
  if (/convertPullRequestToDraft|markPullRequestReadyForReview/.test(query)) {
    const n = Number(String(variables.id).replace('PR_', ''))
    for (const r of hub.repos.values()) { const p = r.pulls.find(p => p.number === n); if (p) p.isDraft = /convertPullRequestToDraft/.test(query) }
    return { status: 200, body: { data: { ok: { pullRequest: { isDraft: true } } } } }
  }
  if (String(query).includes('contributionsCollection')) {
    // The year asked for, or the one that ends today, in weeks that start on Sunday. There are two whole years before hub one.
    const end = variables.to ? Date.parse(variables.to) : Date.now(), length = variables.to ? Math.round((end - Date.parse(variables.from)) / 86_400_000) : 365
    const days = Array.from({ length }, (_, i) => {
      const d = new Date(end - (length - 1 - i) * 86_400_000), n = (i * 7 + (i % 11) * 5) % 13, count = n < 5 || d.getUTCDay() === 0 ? 0 : n - 4
      return { date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), contributionCount: count, contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][Math.ceil(count / 2)] }
    })
    const weeks: any[] = []
    for (const d of days) { if (!weeks.length || d.weekday === 0) weeks.push({ contributionDays: [] }); weeks[weeks.length - 1].contributionDays.push(d) }
    const totals = { totalCommitContributions: 812, totalPullRequestContributions: 64, totalIssueContributions: 21, totalPullRequestReviewContributions: 37 }, year = new Date().getUTCFullYear()
    return { status: 200, body: { data: { viewer: { login: hub.login, thisYear: totals, contributionsCollection: { ...totals, contributionYears: [year, year - 1, year - 2],
      contributionCalendar: { totalContributions: days.reduce((sum, d) => sum + d.contributionCount, 0), weeks } } } } } }
  }
  return repoDetails(hub, { query, variables })
}
