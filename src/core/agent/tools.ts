import { z } from 'zod'
import { db } from '../../database/db'
import { ENTITY_TYPES } from '../model/schemas'
import { queryInput } from '../query'
import { getActiveWorkspaceId } from '../session'
import { displayKey } from '../model/ids'
import { describeTools, toolSchema } from './describe'
import type { DevFlowApi } from './api'

/**
 * DevFlow as a list of tools, for MCP (through the Chrome helper) and WebMCP. One tool per action
 * (task_create, bug_update, …) plus reads and controls. Names use underscores: MCP clients show them as
 * devflow → task_create.
 */
export interface AgentTool {
  name: string
  title: string
  description: string
  inputSchema: unknown
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean }
  run(input: any): Promise<unknown>
}

const schema = (shape: z.ZodRawShape) => toolSchema(z.object(shape))
const empty = schema({})

export function agentTools(api: DevFlowApi): AgentTool[] {
  const actions: AgentTool[] = describeTools().map(t => ({
    name: t.name.replace(/\./g, '_'),
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { destructiveHint: t.destructive },
    run: input => api.call(t.name, input),
  }))

  const reads: AgentTool[] = [
    {
      name: 'overview',
      title: 'Workspace overview',
      description: 'Start here: the active workspace, its projects (with ids), open work by status, milestones, linked repos and what you can do. '
        + 'Use the ids it returns in other tools (projectId, milestoneId, …).',
      inputSchema: empty,
      annotations: { readOnlyHint: true },
      async run() {
        const ws = await db.workspaces.get(await getActiveWorkspaceId())
        if (!ws) return { error: 'No workspace' }
        const live = <T extends { deletedAt: string | null }>(rows: T[]) => rows.filter(r => !r.deletedAt)
        const [projects, tasks, bugs, milestones] = await Promise.all([
          db.projects.where('workspaceId').equals(ws.id).toArray().then(live),
          db.tasks.where('workspaceId').equals(ws.id).toArray().then(live),
          db.bugs.where('workspaceId').equals(ws.id).toArray().then(live),
          db.milestones.where('workspaceId').equals(ws.id).toArray().then(live),
        ])
        const open = tasks.filter(t => t.status !== 'Done' && t.status !== 'Cancelled')
        const count = (rows: { status: string }[]) => rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {})
        return {
          workspace: { id: ws.id, name: ws.name, key: ws.key },
          projects: projects.map(p => ({
            id: p.id, name: p.name, status: p.status, repo: p.repoFullName,
            openTasks: open.filter(t => t.projectId === p.id).length,
          })),
          tasks: { open: open.length, byStatus: count(tasks), inbox: open.filter(t => t.inbox).length, today: open.filter(t => t.today).length },
          bugs: { open: bugs.filter(b => !['Fixed', 'Verified', "Won't Fix"].includes(b.status)).length },
          milestones: milestones.map(m => ({ id: m.id, title: m.title, projectId: m.projectId, dueDate: m.dueDate, status: m.status })),
          linkedRepos: await api.code.repos(),
          recordTypes: ENTITY_TYPES,
          tips: [
            'Find records with query({ type: "task", search: "login", where: { status: ["Todo", "In Progress"] } }).',
            'Create with task_create / bug_create / note_create …; change with *_update ({ id, …fields }).',
            `Items have short keys like ${displayKey(ws.key, 'XXXXXXXXXXXX')}; ids are the long ULIDs.`,
            'Every change can be undone with undo({ runId }).',
          ],
        }
      },
    },
    {
      name: 'query',
      title: 'Find records',
      description: 'Read DevFlow records (tasks, projects, bugs, notes, milestones, snippets, comments, time entries…) with filters, text search, sort and limit.',
      inputSchema: toolSchema(queryInput),
      annotations: { readOnlyHint: true },
      run: input => api.query(input),
    },
    {
      name: 'get',
      title: 'Get one record',
      description: 'Read a single record by type and id.',
      inputSchema: schema({ type: z.enum(ENTITY_TYPES), id: z.string() }),
      annotations: { readOnlyHint: true },
      run: ({ type, id }) => api.get(type, id),
    },
    {
      name: 'list_workspaces',
      title: 'List workspaces',
      description: 'All workspaces, and which one is active. Each can sync to its own GitHub repo.',
      inputSchema: empty,
      annotations: { readOnlyHint: true },
      async run() { return { active: (await api.workspace.current())?.id ?? null, workspaces: await api.workspace.list() } },
    },
    {
      name: 'switch_workspace',
      title: 'Switch workspace',
      description: 'Make another workspace active. Later tools act on it.',
      inputSchema: schema({ id: z.string() }),
      annotations: {},
      run: ({ id }) => api.workspace.switch(id),
    },
    {
      name: 'code_issues',
      title: 'Open issues and PRs',
      description: 'Open GitHub issues and pull requests in the repos linked to this workspace (or one repo). Link a repo with repository_create.',
      inputSchema: schema({ repo: z.string().optional().describe('owner/name'), kind: z.enum(['all', 'issues', 'prs']).optional(), fresh: z.boolean().optional() }),
      annotations: { readOnlyHint: true },
      run: input => api.code.issues(input),
    },
    {
      name: 'code_commits',
      title: 'Recent commits',
      description: 'Recent commits in the linked GitHub repos, newest first.',
      inputSchema: schema({ repo: z.string().optional(), fresh: z.boolean().optional() }),
      annotations: { readOnlyHint: true },
      run: input => api.code.commits(input),
    },
    {
      name: 'notifications',
      title: 'Notifications',
      description: 'The user’s notifications: assignments, mentions, held-back repo changes, finished focus sessions.',
      inputSchema: schema({ unread: z.boolean().optional(), limit: z.number().int().positive().optional() }),
      annotations: { readOnlyHint: true },
      run: input => api.notifications.list(input),
    },
    {
      name: 'agent_runs',
      title: 'Recent agent actions',
      description: 'What agents did recently, with run ids for undo; pending ones wait for the user’s approval.',
      inputSchema: schema({ limit: z.number().int().positive().optional() }),
      annotations: { readOnlyHint: true },
      run: ({ limit }) => api.runs(limit),
    },
    {
      name: 'undo',
      title: 'Undo an action',
      description: 'Undo an earlier action by its runId (returned by every write).',
      inputSchema: schema({ runId: z.string() }),
      annotations: {},
      run: ({ runId }) => api.undo(runId),
    },
    {
      name: 'sync',
      title: 'Sync with GitHub',
      description: 'Pull and push changes with the workspace’s GitHub data repo now.',
      inputSchema: empty,
      annotations: {},
      run: () => api.sync(),
    },
    {
      name: 'open_page',
      title: 'Show in DevFlow',
      description: 'Open DevFlow for the user at a page, e.g. "today", "projects/<id>/board", "issues", or "today?task=<id>" to show a task.',
      inputSchema: schema({ page: z.string() }),
      annotations: {},
      run: async ({ page }) => api.navigate(page),
    },
  ]
  return [...reads, ...actions]
}

/** Run a tool and shape the answer for MCP. */
export async function runTool(tools: AgentTool[], name: string, input: unknown) {
  const tool = tools.find(t => t.name === name)
  if (!tool) return { content: [{ type: 'text', text: `Unknown tool ${name}` }], isError: true }
  try {
    const result: any = await tool.run(input ?? {})
    const isError = result && typeof result === 'object' && result.ok === false
    return { content: [{ type: 'text', text: JSON.stringify(result ?? null, null, 1) }], ...(isError ? { isError: true } : {}) }
  } catch (error) {
    return { content: [{ type: 'text', text: (error as Error).message }], isError: true }
  }
}

export const toolList = (tools: AgentTool[]) => tools.map(({ run: _run, ...t }) => t)
