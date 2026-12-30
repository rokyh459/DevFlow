import type { RestUser } from './repos'

/** What GitHub's REST API sends about alerts, branch rules and visitors: only the fields DevFlow reads. */

interface RestAlert { number: number; state: string; html_url: string; created_at: string }
export interface RestDependencyAlert extends RestAlert {
  dismissed_reason?: string | null; security_advisory?: { severity?: string; summary?: string }
  dependency?: { manifest_path?: string; package?: { name?: string } }
  security_vulnerability?: { vulnerable_version_range?: string; first_patched_version?: { identifier?: string } | null }
}
export interface RestCodeAlert extends RestAlert {
  dismissed_reason?: string | null; rule?: { id?: string; severity?: string; security_severity_level?: string | null; description?: string }
  most_recent_instance?: { message?: { text?: string }; location?: { path?: string; start_line?: number } }
}
export interface RestSecretAlert extends RestAlert {
  resolution?: string | null; secret_type?: string; secret_type_display_name?: string; first_location_detected?: { path?: string } | null
}

/* ── Branch protection ── */

interface RestSwitch { enabled?: boolean }
/** Who a rule makes an exception for. */
export interface RestExceptions { users?: RestUser[]; teams?: { slug: string }[]; apps?: { slug: string }[] }
export interface RestProtection {
  required_pull_request_reviews?: {
    required_approving_review_count?: number; dismiss_stale_reviews?: boolean; require_code_owner_reviews?: boolean; require_last_push_approval?: boolean
    dismissal_restrictions?: RestExceptions; bypass_pull_request_allowances?: RestExceptions
  }
  required_status_checks?: { strict?: boolean; contexts?: string[]; checks?: { context: string; app_id: number | null }[] }
  restrictions?: RestExceptions
  required_conversation_resolution?: RestSwitch; required_linear_history?: RestSwitch; enforce_admins?: RestSwitch; allow_force_pushes?: RestSwitch; allow_deletions?: RestSwitch
  block_creations?: RestSwitch; lock_branch?: RestSwitch; allow_fork_syncing?: RestSwitch
}

/* ── Visitors ── */

interface RestDay { timestamp: string; count: number }
interface RestCounted { count?: number; uniques?: number }
export interface RestViews extends RestCounted { views?: RestDay[] }
export interface RestClones extends RestCounted { clones?: RestDay[] }
export interface RestReferrer { referrer: string; count: number }
export interface RestPath { path: string; count: number }

/** Each person's weeks. GitHub answers with something else while it still counts. */
export interface RestContributorStats { author: RestUser | null; total?: number; weeks?: { /** Unix time, in seconds. */ w: number; a?: number; d?: number; c?: number }[] }
