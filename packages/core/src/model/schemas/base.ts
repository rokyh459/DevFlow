import { z } from 'zod'

export const PROJECT_STATUS = ['Idea', 'Active', 'Paused', 'Done'] as const
export const PRIORITY = ['None', 'Low', 'Medium', 'High', 'Urgent'] as const
export const TASK_STATUS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Cancelled'] as const
export const SIZE = ['XS', 'S', 'M', 'L', 'XL'] as const
/** The parts of a day a task can be planned for (model/dayBlock). */
export const DAY_BLOCK = ['early', 'morning', 'midday', 'afternoon', 'evening', 'night'] as const
export const NOTE_KIND = ['note', 'decision', 'progress', 'handoff'] as const
export const DOC_FORMAT = ['md', 'page', 'file'] as const
export const DOC_TEMPLATE = ['plan', 'spec', 'architecture', 'decision', 'research', 'report', 'blank'] as const
export const VIA = ['ui', 'agent', 'repo', 'github', 'system'] as const
export const LINK_KIND = ['issue', 'pr', 'branch', 'commit'] as const

export const isoDate = z.string().describe('ISO-8601 timestamp')
export const dayDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').describe('Calendar date YYYY-MM-DD')
export const ref = z.string().describe('Id of another record')
export const REPO_NAME = /^[\w.-]+\/[\w.-]+$/
export const PROJECT_KEY = /^[A-Z][A-Z0-9]{0,4}$/

/** Fields every record carries. Managed by DevFlow. */
export const baseShape = {
  id: z.string().describe('ULID, never reused'),
  createdAt: isoDate,
  updatedAt: isoDate,
  createdBy: z.string().nullable().default(null).describe('GitHub login, or the agent’s name'),
  updatedBy: z.string().nullable().default(null),
  via: z.enum(VIA).default('ui').describe('Where the last change came from'),
  deletedAt: isoDate.nullable().default(null).describe('Set when moved to Trash'),
}
export const BASE_KEYS = Object.keys(baseShape) as (keyof typeof baseShape)[]

export const record = <T extends z.ZodRawShape>(shape: T) => z.object({ ...baseShape, ...shape })

export const GOOGLE_REF_KIND = ['mail', 'event', 'file'] as const
export const googleRefSchema = z.object({
  kind: z.enum(GOOGLE_REF_KIND),
  id: z.string().min(1).describe('Gmail threadId, Calendar eventId or Drive fileId'),
  calendarId: z.string().optional().describe('For an event: its calendar'),
  title: z.string().trim().min(1).max(300).describe('Subject, event title or file name, so it reads well without Google'),
})
