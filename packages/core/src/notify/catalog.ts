import type { GoogleService } from '../google/config'

/*
 * Every kind of notification DevFlow can send, in one list. Settings shows a row for each, and the gate reads the
 * defaults from here: adding a kind is one entry.
 */

export const SOURCES = ['app', 'github', 'google'] as const
export type NotifySource = typeof SOURCES[number]
export type Priority = 'high' | 'normal' | 'low'

export interface KindDef {
  kind: string
  source: NotifySource
  /** The group it is listed under in Settings. */
  group: string
  label: string
  hint: string
  /** Sent at all, until the person says otherwise. */
  on: boolean
  /** Raised as a system popup, not only listed in DevFlow. */
  popup: boolean
  priority: Priority
  /** Only while this Google service is connected. */
  needs?: GoogleService
}

const k = (kind: string, source: NotifySource, group: string, label: string, hint: string, o: Partial<Pick<KindDef, 'on' | 'popup' | 'priority' | 'needs'>> = {}): KindDef =>
  ({ kind, source, group, label, hint, on: o.on ?? true, popup: o.popup ?? true, priority: o.priority ?? 'normal', ...(o.needs ? { needs: o.needs } : {}) })

export const KINDS: KindDef[] = [
  k('app.approval', 'app', 'Agents', 'An agent asks to change something', '', { priority: 'high' }),
  k('app.handoff', 'app', 'Agents', 'An agent hands a task over', ''),
  k('app.agent_change', 'app', 'Agents', 'An agent changes something in DevFlow', 'Can be a lot.', { on: false, popup: false, priority: 'low' }),
  k('app.task_due', 'app', 'Due dates', 'A task is due soon', ''),
  k('app.task_overdue', 'app', 'Due dates', 'A task is overdue', ''),
  k('app.milestone_due', 'app', 'Due dates', 'A milestone’s target date is today', ''),
  k('app.secret_due', 'app', 'Due dates', 'A password, key or plan ends soon', '14, 7 and 1 day before.'),
  k('app.place_down', 'app', 'Deployments', 'Production doesn’t answer', '', { priority: 'high' }),
  k('app.deploy_failed', 'app', 'Deployments', 'A deploy failed', ''),
  k('app.routine', 'app', 'Routine', 'A routine starts', ''),
  k('app.habit', 'app', 'Routine', 'A habit’s time has come', ''),
  k('app.streak', 'app', 'Routine', 'A streak ends today', 'Streaks of three days or more.'),
  k('app.review', 'app', 'Routine', 'Time to look back', ''),
  k('app.timer', 'app', 'Routine', 'The focus timer is over', '', { priority: 'high' }),
  k('app.bill', 'app', 'Money', 'A bill is due', ''),
  k('app.budget', 'app', 'Money', 'A budget is nearly used up', 'At 80%, and once it is all spent.'),
  k('app.automation_moved', 'app', 'DevFlow', 'GitHub moved a task', '', { popup: false, priority: 'low' }),
  k('app.backup_failed', 'app', 'DevFlow', 'The backup failed', '', { priority: 'high' }),
  k('app.source_changed', 'app', 'DevFlow', 'A file a doc listens to changed', ''),
  k('app.conflict', 'app', 'DevFlow', 'Something changed in two places', '', { popup: false }),

  k('github.review_requested', 'github', 'Your GitHub inbox', 'Your review is asked for', '', { priority: 'high' }),
  k('github.mention', 'github', 'Your GitHub inbox', 'You or your team are mentioned', '', { priority: 'high' }),
  k('github.assign', 'github', 'Your GitHub inbox', 'Something is assigned to you', ''),
  k('github.ci_activity', 'github', 'Your GitHub inbox', 'A workflow run of yours finished', '', { popup: false }),
  k('github.security_alert', 'github', 'Your GitHub inbox', 'Security alert', '', { priority: 'high' }),
  k('github.approval_requested', 'github', 'Your GitHub inbox', 'A deployment waits for you', '', { priority: 'high' }),
  k('github.thread', 'github', 'Your GitHub inbox', 'Activity in threads you follow', '', { popup: false, priority: 'low' }),

  k('repo.pr_opened', 'github', 'Project repos', 'A pull request is opened', '', { popup: false }),
  k('repo.pr_merged', 'github', 'Project repos', 'A pull request is merged', ''),
  k('repo.pr_closed', 'github', 'Project repos', 'A pull request is closed without merging', '', { popup: false }),
  k('repo.changes_requested', 'github', 'Project repos', 'Changes are requested', ''),
  k('repo.approved', 'github', 'Project repos', 'A pull request is approved', ''),
  k('repo.checks_failing', 'github', 'Project repos', 'Checks fail on a pull request', '', { priority: 'high' }),
  k('repo.issue_opened', 'github', 'Project repos', 'An issue is opened', '', { popup: false }),

  k('google.calendar', 'google', 'Calendar', 'An event is about to start', '', { needs: 'calendar', priority: 'high' }),
  k('google.gmail', 'google', 'Gmail', 'New mail', '', { needs: 'gmail' }),
  k('google.drive_comment', 'google', 'Drive', 'Someone comments on a file', '', { needs: 'drive' }),
  k('google.drive_shared', 'google', 'Drive', 'A file is shared with you', 'Needs access to your whole Drive.', { needs: 'drive', popup: false }),
]

export const KIND = new Map(KINDS.map(d => [d.kind, d]))
export const kindDef = (kind: string) => KIND.get(kind)

export const SOURCE_LABEL: Record<NotifySource, string> = { app: 'DevFlow', github: 'GitHub', google: 'Google' }

/** GitHub's reasons, by the kind they are sent as. */
export const GITHUB_REASON: Record<string, string> = {
  review_requested: 'github.review_requested', mention: 'github.mention', team_mention: 'github.mention', assign: 'github.assign',
  ci_activity: 'github.ci_activity', security_alert: 'github.security_alert', approval_requested: 'github.approval_requested',
}
export const githubKind = (reason: string) => GITHUB_REASON[reason] ?? 'github.thread'
