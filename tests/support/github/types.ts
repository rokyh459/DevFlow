import { FakeGitHub } from '../fakeGitHub'

export interface FakeRepo {
  name: string; private: boolean; branch: string; canPush: boolean
  refs: Map<string, string>
  commits: Map<string, { files: Map<string, string>; message: string; date: string; parent: string | null }>
  issues: any[]; pulls: any[]; comments: { number: number; body: string }[]; releases: any[]
  tags: Map<string, string>
  /** Releases as the REST API keeps them (the GraphQL `releases` above are what the details read). */
  restReleases: any[]
  reviewers: Map<number, string[]>
  labels: { name: string; color: string; description: string }[]
  milestones: { number: number; title: string; description: string; state: string; due_on: string | null }[]
  /** Calls to the Actions API: what was asked, in order. */
  actions: string[]
  reviews: { number: number; event: string; body?: string; comments: any[] }[]
  reactions: { at: string; content: string }[]
  locked: Set<number>
  /** Check runs on the default branch, in GraphQL's shape. */
  checks: any[]
}

export interface Answer { status: number; body?: any; text?: string }
export const ok = (body: any, status = 200): Answer => ({ status, body })
export const no = (status: number, message = 'Not Found'): Answer => ({ status, body: { message } })

/** A request to one repo: what follows its name in the address, and what was sent. */
export interface RepoCall { repo: FakeRepo; method: string; rest: string; q: URLSearchParams; body: any }
/** Null when the address isn't one of a file's routes: the next is asked. */
export type Routes = (hub: FakeGitHub, call: RepoCall) => Answer | null | Promise<Answer | null>
