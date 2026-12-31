import { PROJECT_STATUS, TASK_STATUS, type Status } from './schemas'

/**
 * Statuses. The built-in ones carry the meaning: progress, what is ready, GitHub automation and agents go by them. A
 * person's own status ("Testing") works like one of them: the record keeps that one in `status`, and which of their
 * own it is in `customStatus`. So nothing that reads `status` has to know about it.
 */
export type StatusOf = 'task' | 'project'
export const BUILT_IN: Record<StatusOf, readonly string[]> = { task: TASK_STATUS, project: PROJECT_STATUS }

export interface WithStatus { status: string; customStatus?: string | null }

/** Which of the person's own statuses this has. None when it has since moved on to one that works differently. */
export const customStatusOf = (record: WithStatus, all: readonly Status[]): Status | undefined =>
  record.customStatus ? all.find(s => s.id === record.customStatus && !s.deletedAt && s.base === record.status) : undefined

export const statusName = (record: WithStatus, all: readonly Status[]) => customStatusOf(record, all)?.title ?? record.status
