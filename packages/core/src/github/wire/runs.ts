import type { RestUser } from './repos'

/** What GitHub's REST API sends about Actions: only the fields DevFlow reads. */

export interface RestWorkflow { id: number; name: string; path: string; state: string; html_url: string }
export interface RestRun {
  id: number; name?: string | null; display_title?: string; head_commit?: { message?: string } | null; workflow_id: number; head_branch?: string | null; head_sha: string
  event: string; triggering_actor?: RestUser | null; actor?: RestUser | null; status: string; conclusion: string | null; run_number: number; run_attempt?: number
  run_started_at?: string; created_at: string; updated_at: string; html_url: string; pull_requests?: { number: number }[]
}
interface RestTimed { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null }
export interface RestJob extends RestTimed { id: number; html_url: string; steps?: (RestTimed & { number: number })[] }
export interface RestArtifact { id: number; name: string; size_in_bytes: number; expired?: boolean; created_at: string }

export interface RestVariables { variables?: { name: string; value: string; updated_at: string }[] }
export interface RestSecrets { secrets?: { name: string; updated_at: string }[] }
