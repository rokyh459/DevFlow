/** What GitHub's REST API sends about people and repos: only the fields DevFlow reads. A field it may leave out is optional. */

export interface RestUser { login: string; avatar_url?: string | null; html_url?: string; type?: string; description?: string | null }

/** The signed-in account. */
export interface RestAccount extends RestUser {
  name?: string | null; bio?: string | null; company?: string | null; location?: string | null; blog?: string | null; twitter_username?: string | null
  hireable?: boolean | null; created_at?: string; followers?: number; following?: number
}
export interface RestSocial { provider: string; url: string }
export interface RestEmail { email: string; primary?: boolean; verified?: boolean; visibility?: 'public' | 'private' | null }

export interface RestRepo {
  id?: number; node_id?: string; name?: string; full_name: string; owner?: RestUser; description?: string | null; homepage?: string | null; html_url?: string; default_branch?: string
  topics?: string[]; private?: boolean; fork?: boolean; archived?: boolean; permissions?: { admin?: boolean; push?: boolean }
  language?: string | null; stargazers_count?: number; forks_count?: number; open_issues_count?: number; /** In KB. */ size?: number
  pushed_at?: string | null; updated_at?: string | null
  has_issues?: boolean; has_wiki?: boolean; has_projects?: boolean; has_discussions?: boolean
  /** Only when one repo is read, and only for its admins. */
  delete_branch_on_merge?: boolean; allow_auto_merge?: boolean
}
export interface RestMembership { state: string; role?: string; organization: RestUser }
export interface RestInvitation {
  id: number; expired?: boolean; repository: RestRepo; inviter?: RestUser | null; invitee?: RestUser | null; permissions?: string; html_url?: string; created_at?: string
}
export interface RestCollaborator extends RestUser { role_name?: string }
export interface RestContributor extends RestUser { contributions: number }
export interface RestSubscription { ignored?: boolean; subscribed?: boolean }

export interface RestGistFile { filename: string; language?: string | null; size?: number; truncated?: boolean; content?: string }
export interface RestGist {
  id: string; description?: string | null; public?: boolean; html_url: string; comments?: number; updated_at?: string; files?: Record<string, RestGistFile>
}
export interface RestPackage {
  id: number; name: string; package_type: string; visibility?: string; repository?: RestRepo; html_url: string; version_count?: number; updated_at?: string
}
