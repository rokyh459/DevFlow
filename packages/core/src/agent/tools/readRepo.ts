import * as safety from '../../github/safety'
import * as reads from '../../github/reads'
import { parseRepo, splitRepo } from '../../github/types'
import type { RestComment, RestIssue, RestPull, RestReview } from '../../github/wire/work'
import { getProject } from './context'
import { notBackup } from '../backupRepo'
import { ActionError } from '../../actions/registry'
import { github } from '../../github/token'
import { pageOf, PAGE } from './tell'
import { lean, cleanLog, byFolder, isMade } from '../compact'

export interface RepoRead { projectId: string; what: string; path?: string; number?: number; ref?: string; base?: string; page: number; offset: number }
export const readRepo = async (i: RepoRead): Promise<unknown> => {
    const p = { repo: i.projectId.includes('/') ? parseRepo(i.projectId) : (await getProject(i.projectId)).repo }
    if (!p.repo) throw new ActionError('This project has no GitHub repo.', 'conflict')
    await notBackup(p.repo)
    const gh = await github()
    const ref = splitRepo(p.repo)
    const base = `/repos/${p.repo}`
    const next = (more: boolean) => (more ? { more: `page ${i.page + 1}` } : {})
    const mainBranch = async () => { const r = await gh.getRepo(ref); if (!r) throw new ActionError(`There is no repo ${p.repo}, or the person can’t see it.`, 'not_found'); return r.defaultBranch }
    if (i.what === 'alerts') { const a = await safety.alerts(p.repo, gh); return { open: a.items.filter(x => x.open).length, alerts: a.items.filter(x => x.open).map(({ open: _o, url: _u, ...x }) => x).slice(0, 100), dismissed: a.items.filter(x => !x.open).slice(0, 20).map(x => ({ kind: x.kind, number: x.number, title: x.title, closedAs: x.closedAs })), notAvailable: a.off } }
    if (i.what === 'discussions') {
      // GitHub pages these by cursor: walk to the page asked for.
      let d = await safety.discussions(p.repo, null, gh)
      if (!d.on) return 'Discussions are off in this repo.'
      for (let n = 1; n < i.page && d.more; n++) d = await safety.discussions(p.repo, d.next, gh)
      return { categories: d.categories.map(c => c.name), discussions: d.items.map(({ url: _u, ...x }) => x), ...next(d.more) }
    }
    if (i.what === 'discussion') { if (!i.number) throw new ActionError('Give the discussion’s number.'); const { id: _i, ...d } = await safety.discussion(p.repo, i.number, gh); return pageOf(JSON.stringify(lean({ ...d, thread: d.thread.map(({ canAnswer: _c, ...c }) => c) })), i.offset) }
    if (i.what === 'access') return { people: (await safety.collaborators(p.repo, gh)).map(c => ({ login: c.login, access: c.access, ...(c.invitation ? { invited: true } : {}) })) }
    if (i.what === 'protection') return { branch: i.ref ?? await mainBranch(), ...await safety.protection(p.repo, i.ref ?? await mainBranch(), gh) }
    if (i.what === 'variables') { const v = await safety.variables(p.repo, gh); return { variables: Object.fromEntries(v.variables.map(x => [x.name, x.value])), secrets: v.secrets.map(x => x.name) } }
    if (i.what === 'insights') {
      const [people, langs, visits] = await Promise.all([reads.contributorStats(p.repo, gh).catch(() => null), reads.languages(p.repo, gh), safety.traffic(p.repo, gh).catch(() => null)])
      return { people: people?.map(c => ({ login: c.login, commits: c.commits, additions: c.additions, deletions: c.deletions })) ?? 'GitHub is still counting; ask again in a minute.', languages: langs, ...(visits ? { last14Days: { ...visits, days: undefined } } : {}) }
    }
    if (i.what === 'workflows') {
      const all = await reads.workflows(p.repo, gh), on = i.ref ?? await mainBranch()
      return { workflows: await Promise.all(all.map(async w => ({ id: w.id, name: w.name, path: w.path, state: w.state, ...await reads.dispatchInputs(p.repo!, w.path, on, gh).then(d => (d ? { manual: true, inputs: d } : {}), () => ({})) }))) }
    }
    if (i.what === 'log') { if (!i.number) throw new ActionError('Give the job’s id as number (what: run lists them).'); return pageOf(cleanLog(await reads.jobLog(p.repo, i.number, gh)), i.offset) }
    if (i.what === 'file') {
      if (!i.path) throw new ActionError('Give a path.')
      const text = await gh.getFile(ref, i.path, i.ref)
      if (text === null) throw new ActionError(`There is no ${i.path}${i.ref ? ` at ${i.ref}` : ''}.`, 'not_found')
      return pageOf(text, i.offset)
    }
    if (i.what === 'files') {
      const head = await gh.getHead(ref, i.ref ?? await mainBranch())
      if (!head) throw new ActionError('That branch doesn’t exist, or the repo is empty.', 'not_found')
      const folder = i.path ? `${i.path.replace(/\/$/, '')}/` : ''
      const all = (await gh.getTree(ref, head.treeSha)).map(e => e.path).filter(x => x.startsWith(folder))
      return { total: all.length, files: byFolder(all.slice(0, 500)), ...(all.length > 500 ? { note: 'The first 500. Give a folder as path to see the rest.' } : {}) }
    }
    const all = (files: reads.DiffFile[]) => files.map(f => `--- ${f.previous && f.previous !== f.filename ? `${f.previous} → ` : ''}${f.filename} (${f.status}, +${f.additions} −${f.deletions})\n${!i.path && f.patch && f.patch.length > 1000 && isMade(f.filename) ? '(generated, not shown; path gives it)' : f.patch ?? '(no text diff)'}`).join('\n\n')
    /** Of a change, only what path asks for. */
    const within = (files: reads.DiffFile[], what: string) => {
      const one = i.path ? files.filter(f => f.filename === i.path || f.filename.startsWith(`${i.path!.replace(/\/$/, '')}/`)) : files
      if (i.path && !one.length) throw new ActionError(`That ${what} doesn’t change ${i.path}. It changes: ${files.map(f => f.filename).join(', ')}.`, 'not_found')
      return one
    }
    const patchText = (files: reads.DiffFile[], what: string) => {
      const one = within(files, what), text = all(one)
      // The list of a big one first, so the agent can ask for the files that matter.
      return i.offset || text.length <= PAGE ? pageOf(text, i.offset) : `${one.length} files (path gives one of them):\n${one.map(f => `${f.filename} +${f.additions} −${f.deletions}`).join('\n')}\n\n${pageOf(text, 0)}`
    }
    const short = (c: { sha: string; message: string; author: string | null; date: string }) => ({ sha: c.sha, message: c.message.split('\n')[0], author: c.author, date: c.date })
    if (i.what === 'commits') {
      const r = await reads.commits(p.repo, i.ref ?? await mainBranch(), i.page, i.path, gh)
      return { commits: r.items.map(short), ...next(r.more) }
    }
    if (i.what === 'commit') {
      if (!i.ref) throw new ActionError('Give the commit as ref.')
      const c = await reads.commit(p.repo, i.ref, gh)
      return { sha: c.sha, message: c.message, author: c.author, date: c.date, parents: c.parents, url: c.url, diff: patchText(c.files, 'commit') }
    }
    if (i.what === 'compare') {
      if (!i.ref) throw new ActionError('Give the branch with the changes as ref.')
      const c = await reads.compare(p.repo, i.base ?? await mainBranch(), i.ref, gh)
      return { status: c.status, ahead: c.ahead, behind: c.behind, url: c.url, commits: i.offset || i.path ? undefined : c.commits.map(short), diff: patchText(c.files, 'comparison') }
    }
    if (i.what === 'labels') return { labels: (await reads.labels(p.repo, gh)).map(l => ({ name: l.name, color: l.color, description: l.description })) }
    if (i.what === 'milestones') return { milestones: await reads.milestones(p.repo, gh) }
    if (i.what === 'runs') {
      const r = await reads.runs(p.repo, i.page, { branch: i.ref }, gh)
      return { runs: r.items.map(x => ({ id: x.id, workflow: x.name, title: x.title, branch: x.branch, sha: x.sha.slice(0, 7), event: x.event, status: x.status, conclusion: x.conclusion, at: x.at, pr: x.pr })), ...next(r.more) }
    }
    if (i.what === 'run') {
      if (!i.number) throw new ActionError('Give the run id as number.')
      const [r, js] = await Promise.all([reads.run(p.repo, i.number, gh), reads.jobs(p.repo, i.number, gh)])
      const failed = js.filter(j => j.conclusion === 'failure')
      // The end of each failed job's log is where the error is.
      const logs = await Promise.all(failed.slice(0, 3).map(async j => `=== ${j.name} ===\n${cleanLog(await reads.jobLog(p.repo!, j.id, gh).catch(() => '')).split('\n').slice(-150).join('\n')}`))
      const files = await reads.artifacts(p.repo, i.number, gh).catch(() => [])
      return { ...r, artifacts: files.filter(f => !f.expired).map(f => f.name), jobs: js.map(j => ({ id: j.id, name: j.name, status: j.status, conclusion: j.conclusion, failedSteps: j.steps.filter(s => s.conclusion === 'failure').map(s => s.name) })), ...(logs.length ? { failedLogs: pageOf(logs.join('\n\n'), i.offset) } : {}) }
    }
    if (i.what === 'reviews') {
      if (!i.number) throw new ActionError('Give the pull request number.')
      const [rs, cs, ts] = await Promise.all([reads.reviews(p.repo, i.number, gh), reads.reviewComments(p.repo, i.number, gh), reads.reviewThreads(p.repo, i.number, gh).catch(() => [])])
      return {
        reviews: rs.filter(r => r.state !== 'PENDING').map(r => ({ id: r.id, author: r.author, state: r.state, body: r.body, at: r.at })),
        threads: cs.filter(c => !c.replyTo).map(c => {
          const t = ts.find(t => t.commentIds.includes(c.id))
          return { threadId: t?.id, resolved: t?.resolved ?? false, path: c.path, line: c.line, side: c.side, comments: [c, ...cs.filter(x => x.replyTo === c.id)].map(x => ({ id: x.id, author: x.author, body: x.body, at: x.at })) }
        }),
      }
    }
    if (i.what === 'tags') { const r = await reads.tags(p.repo, i.page, gh); return { tags: r.items, ...next(r.more) } }
    if (i.what === 'releases') {
      const r = await reads.releases(p.repo, i.page, gh)
      return { releases: r.items.map(x => ({ id: x.id, name: x.name, tag: x.tag, draft: x.draft, prerelease: x.prerelease, at: x.at, notes: x.body.length > 2000 ? `${x.body.slice(0, 2000)}…` : x.body })), ...next(r.more) }
    }
    if (!i.number) throw new ActionError('Give a number.')
    if (i.what === 'diff') {
      return patchText(await reads.pullFiles(p.repo, i.number, gh), 'pull request')
    }
    const x = (await gh.call<RestIssue>('GET', `${base}/issues/${i.number}`))!
    const [comments, pull, reviews, links] = await Promise.all([
      gh.page<RestComment>(`${base}/issues/${i.number}/comments`, i.page, 30), x.pull_request ? gh.call<RestPull>('GET', `${base}/pulls/${i.number}`) : null,
      x.pull_request ? gh.call<RestReview[]>('GET', `${base}/pulls/${i.number}/reviews?per_page=100`) : null, x.pull_request ? null : reads.issueLinks(p.repo, i.number, gh).catch(() => null),
    ])
    const cut = (text?: string | null) => (text && text.length > 4000 ? `${text.slice(0, 4000)}… (cut; ${text.length} characters)` : text)
    return {
      number: x.number, title: x.title, state: pull?.merged ? 'merged' : x.state, author: x.user?.login, labels: (x.labels ?? []).map(l => l.name), assignees: (x.assignees ?? []).map(a => a.login), milestone: x.milestone?.title, url: x.html_url,
      ...(pull ? { head: pull.head?.ref, sha: pull.head?.sha, base: pull.base?.ref, draft: pull.draft || undefined, mergeable: pull.mergeable, changes: `${pull.changed_files} files, +${pull.additions} −${pull.deletions}` } : {}),
      // The text only with the first page of comments: it doesn't change from page to page.
      ...(i.page === 1 ? { body: x.body && pageOf(x.body, i.offset), links } : {}),
      comments: comments.items.map(c => ({ id: c.id, by: c.user?.login, at: c.created_at, text: cut(c.body) })), ...next(comments.more),
      ...(i.page === 1 ? { reviews: reviews?.filter(r => r.state !== 'PENDING').map(r => ({ by: r.user?.login, state: r.state, text: cut(r.body) })) } : {}),
    }
}
