export interface RepoRef { owner: string; repo: string }
export interface Head { commitSha: string; treeSha: string }
export interface TreeEntry { path: string; sha: string; /** In bytes. */ size: number; /** 100644, 100755 (can be run) or 120000 (a symlink). */ mode: string }
export interface FileWrite {
  path: string
  /** null deletes the file. */
  content: string | null
  /** content is base64, for files that aren't text. */
  binary?: boolean
  /** 100755 for a script that can be run; 100644 when left out. */
  mode?: string
}
export interface RepoInfo { fullName: string; defaultBranch: string; canPush: boolean; private: boolean; /** In bytes, its history included. GitHub works it out now and then, so it lags. */ size: number }

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export class NonFastForwardError extends Error {}

export const splitRepo = (fullName: string): RepoRef => {
  const [owner, repo] = fullName.split('/')
  return { owner, repo }
}

/** "owner/repo" from "owner/repo", a github.com URL or a clone URL; null when it is none of those. */
export const parseRepo = (input: string): string | null => {
  const m = /^(?:(?:https?:\/\/|git@|ssh:\/\/git@)?(?:www\.)?github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(input.trim())
  return m ? `${m[1]}/${m[2]}` : null
}
