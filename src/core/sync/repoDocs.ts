import { z } from 'zod'
import { createInput } from '../actions/entities'
import { BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, memberSchema, type Workspace } from '../model/schemas'
import { FORMAT_VERSION } from './files'

/** JSON Schema for one record file, as it appears in the repo (no workspaceId). */
export function fileSchema(type: (typeof ENTITY_TYPES)[number]) {
  const schema = (ENTITY_SCHEMAS[type] as z.ZodObject<any>).omit({ workspaceId: true })
  return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })
}

export function generatedFiles(workspace: Workspace): Record<string, string> {
  const files: Record<string, string> = {}
  for (const type of ENTITY_TYPES) {
    files[`schema/${type}.schema.json`] = `${JSON.stringify({ $id: `devflow/${type}`, title: ENTITY_META[type].label, ...fileSchema(type) }, null, 2)}\n`
  }
  files['schema/members.schema.json'] = `${JSON.stringify(z.toJSONSchema(z.array(memberSchema), { io: 'input' }), null, 2)}\n`
  files['AGENTS.md'] = agentsMd(workspace)
  return files
}

const fieldList = (type: (typeof ENTITY_TYPES)[number]) => {
  const shape = createInput(type).shape as Record<string, z.ZodType>
  return Object.entries(shape).map(([k, v]) => {
    const json = z.toJSONSchema(v, { io: 'input', unrepresentable: 'any' }) as any
    const kind = json.enum ? json.enum.map((e: string) => `\`${e}\``).join(' / ') : json.type ?? (json.anyOf ? json.anyOf.map((a: any) => a.type ?? a.enum).join(' | ') : 'any')
    const required = !(v.safeParse(undefined).success)
    return `\`${k}\`${required ? ' **(required)**' : ''}: ${kind}${json.description ? ` — ${json.description}` : ''}`
  }).join('; ')
}

export function agentsMd(workspace: Workspace) {
  const types = ENTITY_TYPES.map(type => {
    const m = ENTITY_META[type]
    return `### ${m.label} — \`${m.folder}/<id>.${m.markdown ? 'md' : 'json'}\`\n\n${fieldList(type)}\n`
  }).join('\n')

  return `# DevFlow data repo — instructions for AI agents

This repository is the synced data of the DevFlow workspace **${workspace.name}** (key \`${workspace.key}\`).
The DevFlow browser extension pulls every change made here, validates it, and shows it to the team.
You may create, edit and trash records by editing files in this repo and committing to the default branch.

## Rules

1. **One file per record.** JSON files hold one object. Markdown types (notes, snippets) are YAML front-matter
   followed by the body, which is the \`content\` field.
2. **Creating a record:** add a file in the type's folder. You may name it anything (\`tasks/fix-login.json\`) and
   leave out the managed fields (${BASE_KEYS.filter(k => k !== 'workspaceId').map(k => `\`${k}\``).join(', ')}); DevFlow assigns an id,
   renames the file to \`<id>.json\` and fills them in on its next sync. Only the required fields are needed.
3. **Editing:** change only the fields you mean to. Leave \`id\` and \`createdAt\` alone. Updating \`updatedAt\` to the
   current ISO time is appreciated but not required.
4. **Deleting:** set \`deletedAt\` to the current ISO time (moves it to Trash, restorable). Deleting the file removes
   the record permanently; prefer \`deletedAt\`.
5. **References** between records use ids: \`projectId\`, \`parentId\` (subtask of), \`milestoneId\`, \`taskId\`, \`targetId\`.
   People are GitHub logins (\`assignees\`, comment \`@mentions\`).
6. **Validation:** files that don't match \`schema/<type>.schema.json\` are rejected by DevFlow and overwritten with the
   last valid version; the rejected content is kept in the app under Sync → Rejected changes.
7. **Do not edit** \`AGENTS.md\`, \`schema/\` or \`activity/\`: DevFlow regenerates them. \`members.json\` (roles) may only be
   changed by admins.
8. **Roles apply to repo edits too.** Once \`members.json\` lists people, a commit whose author is a viewer (or not a
   member) is held back for an admin instead of applied, and the files are restored. Commit as a member or admin.
9. Commit with a message saying what you did; your commit author appears in DevFlow's activity feed.

## Files

- \`devflow.json\` — format version (${FORMAT_VERSION}) and the workspace name and key.
- \`members.json\` — \`[{ "login", "role": "viewer" | "member" | "admin" }]\`.
- \`activity/YYYY-MM.jsonl\` — append-only log of changes, one JSON object per line.
- \`schema/\` — JSON Schema for every record type.

## Record types

${types}
## Example: add a task

\`\`\`json
// tasks/write-release-notes.json
{
  "title": "Write release notes for v2",
  "status": "Todo",
  "priority": "High",
  "dueDate": "2026-12-20"
}
\`\`\`

## Working live instead

If you can drive a browser, open the DevFlow extension page and call \`await devflow.help()\` in it: it lists typed tools
(\`devflow.call("task.create", {...})\`) that apply instantly, with undo.
`
}
