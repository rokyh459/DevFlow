import type { RestUser } from './repos'

/** What GitHub's REST API sends about commits, files and releases: only the fields DevFlow reads. */

interface RestSignature { name?: string; date?: string }
export interface RestFile {
  filename: string; previous_filename?: string; status: 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged'
  additions?: number; deletions?: number; patch?: string; sha?: string | null
}
export interface RestCommit {
  sha: string; html_url?: string; author?: RestUser | null; parents?: { sha: string }[]
  commit: { message: string; author?: RestSignature | null; committer?: RestSignature | null; verification?: { verified?: boolean } }
  /** Only when one commit is read. */
  stats?: { additions?: number; deletions?: number }; files?: RestFile[]
}
export interface RestCompare {
  status: 'ahead' | 'behind' | 'identical' | 'diverged'; ahead_by?: number; behind_by?: number; html_url: string; commits?: RestCommit[]; files?: RestFile[]
}
export interface RestBranch { name: string; commit?: { sha: string } }
export interface RestTag { name: string; commit: { sha: string } }

/* ── Git's own objects ── */

export interface RestSha { sha: string }
export interface RestRef { object: { sha: string } }
export interface RestGitCommit { sha: string; tree: { sha: string } }
export interface RestTreeEntry { path: string; type: 'blob' | 'tree' | 'commit'; sha: string; size?: number; mode?: string }
export interface RestTree { tree?: RestTreeEntry[]; truncated?: boolean }
export interface RestBlob { encoding: string; content: string }
/** A file at a path. A folder is answered as a list of these, without their contents. */
export interface RestContent { type: string; path?: string; sha: string; size?: number; encoding?: string; content?: string }

/* ── Releases ── */

export interface RestRelease {
  id: number; name?: string | null; tag_name: string; target_commitish: string; body?: string | null; html_url: string; author?: RestUser | null
  draft?: boolean; prerelease?: boolean; published_at?: string | null; created_at: string
  assets?: { id: number; name: string; size: number; download_count?: number; browser_download_url: string }[]
}
export interface RestReleaseNotes { name?: string; body?: string }
