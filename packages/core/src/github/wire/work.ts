import type { RestRepo, RestUser } from './repos'

/** What GitHub's REST API sends about issues, pull requests and notifications: only the fields DevFlow reads. */

export interface RestLabel { name: string; color: string; description?: string | null }
export interface RestMilestone {
  number: number; title: string; description?: string | null; state: 'open' | 'closed'; due_on: string | null; open_issues: number; closed_issues: number; html_url: string
}
/** How many of each, by GitHub's name for it (`+1`, `heart` …), beside its address and total. */
export type RestReactions = Record<string, string | number>

export interface RestIssue {
  id: number; node_id: string; number: number; title: string; body?: string | null; html_url: string; state: 'open' | 'closed'; state_reason?: string | null; draft?: boolean
  user?: RestUser | null; assignees?: RestUser[] | null; labels?: RestLabel[]; comments?: number; locked?: boolean; reactions?: RestReactions; milestone?: RestMilestone | null
  created_at: string; updated_at: string; closed_at: string | null
  /** There when it is a pull request. */
  pull_request?: { merged_at?: string | null }
}
/** An issue or pull request that a search found. */
export interface RestFoundIssue extends RestIssue { repository_url: string }

export interface RestPull {
  id: number; node_id: string; number: number; title: string; body?: string | null; html_url: string; state: 'open' | 'closed'; draft?: boolean
  user?: RestUser | null; head: { ref: string; sha: string }; base: { ref: string }
  requested_reviewers?: RestUser[]; labels?: RestLabel[]
  created_at: string; updated_at: string; merged_at: string | null; closed_at: string | null
  /** Only when one pull request is read. */
  merged?: boolean; mergeable?: boolean | null; mergeable_state?: string; additions?: number; deletions?: number; changed_files?: number; auto_merge?: object | null
}
export interface RestMerge { sha: string; merged?: boolean; message?: string }

export interface RestComment { id: number; user?: RestUser | null; body?: string | null; html_url: string; created_at: string; updated_at: string; reactions?: RestReactions }
export interface RestReviewComment extends RestComment {
  path: string; line?: number | null; original_line?: number | null; start_line?: number | null; side?: 'LEFT' | 'RIGHT'; in_reply_to_id?: number
}
export interface RestReview {
  id: number; user?: RestUser | null; state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING'; body?: string | null; submitted_at?: string; html_url?: string
}

export interface RestNotification {
  id: string; reason: string; unread?: boolean; updated_at: string; repository: RestRepo
  subject: { title: string; type: string; /** Its address in the API. */ url?: string | null; latest_comment_url?: string | null }
}

/* ── Search ── */

export interface RestFoundCode { path: string; html_url: string; repository: RestRepo; text_matches?: { fragment: string }[] }
export interface RestFound<T> { total_count?: number; items?: T[] }
