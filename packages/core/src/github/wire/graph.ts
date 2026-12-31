/** What every GraphQL answer is made of. The shape of an answer stands beside its query. */

/** A list. A part the sign-in may not read comes back as null, and so can the list itself. */
export interface Nodes<T> { nodes?: (T | null)[] | null; totalCount?: number; pageInfo?: PageInfo }
export interface PageInfo { hasNextPage: boolean; endCursor: string | null }
export interface Login { login: string }
/** Who wrote a commit: a name, and an account when the email belongs to one. */
export interface GitAuthor { name?: string | null; user?: Login | null }

export const nodesOf = <T>(list: Nodes<T> | null | undefined): T[] => (list?.nodes ?? []).filter(n => !!n) as T[]
export const totalOf = (list: { totalCount?: number } | null | undefined): number => list?.totalCount ?? 0

/** For a query about one repo. */
export interface RepoAnswer<T> { repository?: T | null }
export interface ViewerAnswer<T> { viewer?: T | null }

/** The whole answer, for what is read past the client: GitHub answers 200 with errors in it. */
export interface GraphAnswer<T> { data: T; errors?: { type?: string; message: string }[] }
