import { z } from 'zod'
import { db } from '@devflow/core/database/db'
import { buildPlan, isClosed, isLive, progressOf, taskKey } from '@devflow/core/model/plan'
import { statusName } from '@devflow/core/model/status'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { FORMAT_VERSION, pathFor } from '@devflow/core/sync/files'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { backupIdOf, getWorkspace } from '@devflow/core/workspace/registry'

/** Which workspace the repo is the backup of, so no other workspace ever uses it, and how it looks for a restore. */
async function workspaceMeta() {
  const id = currentWorkspace()
  const ws = await getWorkspace(id)
  return { id: ws ? backupIdOf(ws) : id, name: ws?.name ?? 'Personal', emoji: ws?.logo.emoji ?? null, image: ws?.logo.image ?? null, color: ws?.color ?? 'blue' }
}

/** Files DevFlow writes into the backup repo for people and agents reading it there. */
export async function generatedFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {
    'devflow.json': `${JSON.stringify({ app: 'devflow', format: FORMAT_VERSION, workspace: await workspaceMeta() }, null, 2)}\n`,
    'AGENTS.md': AGENTS,
    'README.md': await readme(),
  }
  for (const type of ENTITY_TYPES) {
    const schema = z.toJSONSchema(ENTITY_SCHEMAS[type], { io: 'input', unrepresentable: 'any' })
    files[`schema/${type}.schema.json`] = `${JSON.stringify({ title: ENTITY_META[type].label, ...schema }, null, 2)}\n`
  }
  return files
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()

async function readme() {
  const [projects, phases, milestones, tasks, docs, statuses] = await Promise.all([
    db.projects.toArray(), db.phases.toArray(), db.milestones.toArray(), db.tasks.toArray(), db.docs.toArray(), db.statuses.toArray(),
  ])
  const live = projects.filter(isLive).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const of = <T extends { projectId: string | null; deletedAt: string | null }>(rows: T[], id: string) => rows.filter(r => r.projectId === id && isLive(r))
  const parts = [
    '# DevFlow backup',
    'Everything in DevFlow: projects, roadmaps, tasks, notes and docs. DevFlow keeps this up to date; sign in with the same GitHub account on another computer to get it all back. Keep this repo private.',
    live.length ? ['| Project | Status | Progress | Open tasks | Repo |', '|---|---|---|---|---|', ...live.map(p => {
      const own = of(tasks, p.id)
      return `| [${cell(p.name)}](#${p.key.toLowerCase()}) | ${cell(statusName(p, statuses))} | ${progressOf(own).percent}% | ${own.filter(t => !isClosed(t)).length} | ${p.repo ? `[${p.repo}](https://github.com/${p.repo})` : '—'} |`
    })].join('\n') : '_No projects yet._',
  ]
  for (const p of live) {
    const own = of(tasks, p.id)
    const lines = [`<a id="${p.key.toLowerCase()}"></a>\n\n## ${p.name} (${p.key})`]
    if (p.goal) lines.push(p.goal)
    // A fixed "today": this file must not change by itself when a date passes.
    for (const { phase, milestones: list, progress } of buildPlan(of(phases, p.id), of(milestones, p.id), own, '0000-00-00')) {
      lines.push(`### ${phase?.title ?? 'Other milestones'} · ${progress.percent}%`)
      for (const m of list) {
        lines.push([`**${m.milestone.title}**${m.milestone.targetDate ? ` · ${m.milestone.targetDate}` : ''} · ${m.progress.done}/${m.progress.total}`,
          ...m.tasks.filter(t => !t.parentId).map(t => `- [${t.status === 'Done' ? 'x' : ' '}] [${taskKey(t, p)}](${pathFor('task', t)}) ${t.title}`)].join('\n'))
      }
    }
    const written = of(docs, p.id)
    if (written.length) lines.push(`**Docs:** ${written.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map(d => `[${d.title}](${pathFor('doc', d)})`).join(' · ')}`)
    parts.push(lines.join('\n\n'))
  }
  const loose = tasks.filter(t => !t.projectId && !t.parentId && isLive(t) && !isClosed(t)).sort((a, b) => a.id.localeCompare(b.id))
  const looseDocs = docs.filter(d => !d.projectId && isLive(d)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  if (loose.length || looseDocs.length) {
    parts.push(['## Unsorted', ...(loose.length ? [loose.map(t => `- [ ] [${cell(t.title)}](${pathFor('task', t)})`).join('\n')] : []),
      ...(looseDocs.length ? [`**Docs:** ${looseDocs.map(d => `[${d.title}](${pathFor('doc', d)})`).join(' · ')}`] : [])].join('\n\n'))
  }
  return `${parts.join('\n\n')}\n`
}

const AGENTS = `# DevFlow backup: notes for AI agents

This repo is the backup of the DevFlow browser extension. **Prefer DevFlow's MCP tools**: they check, link and
can undo what you do. Edit these files only when the tools aren't available.

- One file per record, named by its id. \`schema/<type>.schema.json\` has the exact fields.
- JSON records are one object. Notes, snippets and Markdown docs are YAML front matter, then the text.
  HTML docs start with a \`<!--devflow … -->\` comment that holds the fields.
- \`status\` is one of the built-in ones. \`customStatus\` is the id of one the person added (\`statuses/\`), whose \`base\` is then the \`status\`.
- To add a record, put a file with any name in its folder (\`tasks/fix-login.json\`) with at least the required
  fields. DevFlow gives it an id and renames it.
- To edit, change only the fields you mean to. To delete, set \`deletedAt\` to the current ISO time.
- Files that don't match the schema are not applied; DevFlow shows them to the person under Settings → Backup.
- \`journals/\` is the person's private diary. Don't read it, quote it or change it unless they ask you to.
- \`days/\` holds what was done of each habit (\`habits/\`), one file a day. Its name comes from the date, so don't add files there.
- \`modules.json\` says which parts of DevFlow are turned off.
- \`routines.json\` holds the person's settings for their routine.
- \`skills.json\` lists the skills repos the person connected. Only they connect one, so leave it as it is.
- \`google.json\` says which Google calendar and Drive folders are DevFlow's. Leave it as it is.
- \`notifications.json\` holds the person's notification settings. Change it only when they ask; leave out what you don't change.
- \`shortcuts.json\` holds the keyboard shortcuts the person changed. Leave it as it is unless they ask.
- \`sounds/\` holds notification sounds the person added: \`<id>.json\` (name, the part that plays in seconds, volume) and the audio file \`<id>.<ext>\` beside it. Leave them alone unless asked.
- \`README.md\`, \`AGENTS.md\`, \`devflow.json\`, \`schema/\` and \`activity/\` are generated. Don't edit them.
`
