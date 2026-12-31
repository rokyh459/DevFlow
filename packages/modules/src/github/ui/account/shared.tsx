import React, { useEffect, useMemo, useRef } from 'react'
import { TriangleAlert } from 'lucide-react'
import { create } from 'zustand'
import '@devflow/core/actions/account'
import { readKey } from '@devflow/core/github/reads'
import { repoAct, useProjects } from '@devflow/kit/data/hooks'
import { useAuth } from '@devflow/kit/data/format'
import { Button, readSeen, writeSeen } from '@devflow/ui'
import { useRead } from '../useRead'

/** Goes up after every change: everything shown about the account is then read again. */
const useRevision = create<{ n: number }>(() => ({ n: 0 }))
export const refreshAccount = () => useRevision.setState(s => ({ n: s.n + 1 }))

/** Change something on the person's GitHub account. The click is the permission. */
export async function accountAct<N extends string>(name: N, input: unknown) {
  const r = await repoAct(name, input)
  if (r) refreshAccount()
  return r
}

/** What to draw a list's ghost from while it's read for the first time (see Ghost). */
export function useSeen<T>(what: string, data: T | undefined, sample: T) {
  const login = useAuth()?.login, key = `account/${login}/${what}`
  useEffect(() => { if (login && data !== undefined) writeSeen(key, data) }, [key, data])
  return useMemo(() => readSeen(key, sample), [key])
}

/** Part of the account. While it is read again, what was there stays on screen. Another account starts empty. */
export function useAccount<T>(what: string, load: () => Promise<T>) {
  const login = useAuth()?.login
  const n = useRevision(s => s.n)
  const r = useRead(login ? readKey(`account/${login}`, what, n) : null, load)
  const last = useRef<{ of: string; data: T } | null>(null)
  const of = `${login}:${what}`
  if (r.data !== undefined) last.current = { of, data: r.data }
  return { ...r, data: r.data ?? (last.current?.of === of ? last.current.data : undefined) }
}
/** The key a list read page by page goes by. */
export const useAccountKey = (what: string) => { const login = useAuth()?.login, n = useRevision(s => s.n); return login ? readKey(`account/${login}`, what, n) : null }

export const Problem = ({ error, retry }: { error: string; retry: () => void }) =>
  <p className="notice amber"><TriangleAlert size={15} /><span style={{ flex: 1 }}>{error}</span><Button small onClick={retry}>Try again</Button></p>

/** The DevFlow project a repo belongs to, if any. */
export function useProjectOf() {
  const projects = useProjects() ?? []
  const by = new Map(projects.filter(p => p.repo).map(p => [p.repo!.toLowerCase(), p]))
  return (fullName: string) => by.get(fullName.toLowerCase())
}

/** The colours github.com gives languages, for lists where GitHub's answer has only the name. */
const COLORS: Record<string, string> = {
  TypeScript: '#3178c6', JavaScript: '#f1e05a', Python: '#3572a5', Dart: '#00b4ab', HTML: '#e34c26', CSS: '#663399', SCSS: '#c6538c', Shell: '#89e051', Go: '#00add8', Rust: '#dea584', Java: '#b07219', Kotlin: '#a97bff',
  Swift: '#f05138', C: '#555555', 'C++': '#f34b7d', 'C#': '#178600', PHP: '#4f5d95', Ruby: '#701516', Vue: '#41b883', Svelte: '#ff3e00', Lua: '#000080', 'Jupyter Notebook': '#da5b0b', Dockerfile: '#384d54', QML: '#44a51c', Astro: '#ff5a03', MDX: '#fcb32c',
}
export const Language = ({ name, color }: { name: string; color?: string | null }) =>
  <span className="acc-lang"><i style={{ background: color ?? COLORS[name] ?? 'var(--text-faint)' }} aria-hidden="true" />{name}</span>

export const External = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>
/** Only addresses that open a web page become links: a profile's website can be any text. */
export const webUrl = (text: string) => { try { const u = new URL(/^[a-z][\w+.-]*:/i.test(text) ? text : `https://${text}`); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null } }
