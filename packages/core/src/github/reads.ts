/**
 * What the GitHub tab reads only when someone opens it: another branch's commits, a commit or a compare with its
 * diff, a pull request's files, the code, tags, releases, Actions runs. Each read is one small request,
 * kept in memory for a while (by its key), and never stored: the snapshot stays the one light background query.
 */

export * from './reads/cache'
export * from './reads/code'
export * from './reads/releases'
export * from './reads/lists'
export * from './reads/talk'
export * from './reads/runs'
export * from './reads/people'
