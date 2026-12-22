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
  k('app.approval', 'app', 'Agents', 'An agent asks to change something', 'It waits on the Approvals page until you decide.', { priority: 'high' }),
  k('app.handoff', 'app', 'Agents', 'An agent hands a task over', 'With what it did and what is next.'),
  k('app.agent_change', 'app', 'Agents', 'An agent changes something in DevFlow', 'Every task, note or doc it writes. Can be a lot.', { on: false, popup: false, priority: 'low' }),
  k('app.task_due', 'app', 'Due dates', 'A task is due soon', 'Before its time, or in the morning of its day.'),
  k('app.task_overdue', 'app', 'Due dates', 'A task is overdue', 'Once, when its time has passed.'),
  k('app.milestone_due', 'app', 'Due dates', 'A milestone’s target date is today', 'In the morning of the day.'),
  k('app.routine', 'app', 'Routine', 'A routine starts', 'For routines with a time and a reminder. One for all of its habits.'),
  k('app.habit', 'app', 'Routine', 'A habit’s time has come', 'For habits on their own with a time and a reminder.'),
  k('app.streak', 'app', 'Routine', 'A streak ends today', 'In the evening, for streaks of three days or more that aren’t safe yet.'),
  k('app.review', 'app', 'Routine', 'Time to look back', 'For the review of the day and of the week, once you turn their reminders on in Settings → Routine.'),
  k('app.timer', 'app', 'Routine', 'The focus timer is over', 'After a round of work, and after a break.', { priority: 'high' }),
  k('app.automation_moved', 'app', 'DevFlow', 'GitHub moved a task', 'A branch, PR or issue changed its status.', { popup: false, priority: 'low' }),
  k('app.backup_failed', 'app', 'DevFlow', 'The backup failed', 'Once until a backup works again.', { priority: 'high' }),
  k('app.conflict', 'app', 'DevFlow', 'Something changed in two places', 'Pick the version to keep in Settings.', { popup: false }),

  k('github.review_requested', 'github', 'Your GitHub inbox', 'Your review is asked for', 'On a pull request in any repo.', { priority: 'high' }),
  k('github.mention', 'github', 'Your GitHub inbox', 'You or your team are mentioned', 'In an issue, pull request or discussion.', { priority: 'high' }),
  k('github.assign', 'github', 'Your GitHub inbox', 'Something is assigned to you', 'An issue or pull request.'),
  k('github.ci_activity', 'github', 'Your GitHub inbox', 'A workflow run of yours finished', 'GitHub Actions you started.', { popup: false }),
  k('github.security_alert', 'github', 'Your GitHub inbox', 'Security alert', 'A vulnerable dependency or a leaked secret.', { priority: 'high' }),
  k('github.approval_requested', 'github', 'Your GitHub inbox', 'A deployment waits for you', 'An environment you protect.', { priority: 'high' }),
  k('github.thread', 'github', 'Your GitHub inbox', 'Activity in threads you follow', 'Comments and changes on what you opened, commented on or watch.', { popup: false, priority: 'low' }),

  k('repo.pr_opened', 'github', 'Project repos', 'A pull request is opened', 'By someone else, in a project’s repo.', { popup: false }),
  k('repo.pr_merged', 'github', 'Project repos', 'A pull request is merged', 'In a project’s repo.'),
  k('repo.pr_closed', 'github', 'Project repos', 'A pull request is closed without merging', 'In a project’s repo.', { popup: false }),
  k('repo.changes_requested', 'github', 'Project repos', 'Changes are requested', 'A review asks for changes to a pull request.'),
  k('repo.approved', 'github', 'Project repos', 'A pull request is approved', 'It can be merged.'),
  k('repo.checks_failing', 'github', 'Project repos', 'Checks fail on a pull request', 'CI that passed or was running now fails.', { priority: 'high' }),
  k('repo.issue_opened', 'github', 'Project repos', 'An issue is opened', 'By someone else, in a project’s repo.', { popup: false }),

  k('google.calendar', 'google', 'Calendar', 'An event is about to start', 'In the calendars you show in Google.', { needs: 'calendar', priority: 'high' }),
  k('google.gmail', 'google', 'Gmail', 'New mail', 'Which mail counts is set just below.', { needs: 'gmail' }),
  k('google.drive_comment', 'google', 'Drive', 'Someone comments on a file', 'On files DevFlow can see.', { needs: 'drive' }),
  k('google.drive_shared', 'google', 'Drive', 'A file is shared with you', 'Needs “Whole Drive” to see files DevFlow didn’t make.', { needs: 'drive', popup: false }),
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
