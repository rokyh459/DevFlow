/*
 * One sign-in for the extension and the desktop app: what the two tell each other about the GitHub and Google
 * accounts, and who is right when they differ. Pure; `link.ts` keeps it in step.
 *
 * Both run on one computer, so their clocks are the same one.
 */

/** A sign-in as one side has it. */
export interface Entry {
  /** What chrome.storage holds under the key (GitHubAuth, GoogleAccount, or `{ sameAs }`), or null when signed out. */
  value: Record<string, unknown> | null
  /** Whose it is. */
  account: string | null
  /** When the person signed in to it. 0: before the two knew each other. */
  since: number
  /** When it last changed: signing in, a renewed token, a service turned on. */
  at: number
  /** The last sign-out here, so it can be told to a side that wasn't running then. */
  out: { account: string; at: number } | null
}
export type Meta = Omit<Entry, 'value'>
export type Kind = 'github' | 'google'

/** The same text for the same value, whatever order its keys are in. */
export const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join()}]`
    : v && typeof v === 'object' ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`).join()}}`
      : JSON.stringify(v) ?? 'null'

export function accountOf(kind: Kind, value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const v = value as { sameAs?: unknown; login?: unknown; email?: unknown }
  if (kind === 'github' && typeof v.sameAs === 'string') return `=${v.sameAs}`
  const name = kind === 'github' ? v.login : v.email
  return typeof name === 'string' && name ? name.toLowerCase() : null
}

/** What is known about a sign-in after looking at it again. `touched`: it was changed here just now. */
export function look(kind: Kind, value: unknown, meta: Meta | undefined, now: number, touched = false): Entry {
  const account = accountOf(kind, value)
  const v = account ? value as Record<string, unknown> : null
  if (!meta) return { value: v, account, since: touched && account ? now : 0, at: touched && account ? now : 0, out: null }
  if (account === meta.account) return { ...meta, value: v, at: touched && account ? now : meta.at }
  const out = meta.account ? { account: meta.account, at: now } : meta.out
  return { value: v, account, since: account ? now : 0, at: now, out }
}

const rank = (a: unknown) => ['off', 'read', 'ask'].indexOf(a as string)
/** Both were on the same account before they met: for GitHub the token that lasts longest, for Google both sides' services. */
function join(kind: Kind, a: Entry, b: Entry): Entry {
  const [x, y] = canon(a.value) < canon(b.value) ? [a, b] : [b, a]
  if (kind === 'github') return (Number(x.value!.expiresAt) || 0) > (Number(y.value!.expiresAt) || 0) ? x : y
  const both = (k: string) => [...new Set([x, y].flatMap(e => (Array.isArray(e.value![k]) ? e.value![k] as string[] : [])))].sort()
  // What agents may do: the stricter of the two.
  const agents: Record<string, unknown> = { ...x.value!.agents as object }
  for (const [s, may] of Object.entries((y.value!.agents ?? {}) as object)) agents[s] = !(s in agents) || rank(may) < rank(agents[s]) ? may : agents[s]
  return { ...y, value: { ...y.value, services: both('services'), ...(x.value!.scopes && y.value!.scopes ? { scopes: both('scopes') } : { scopes: undefined }), agents } }
}

/**
 * What this side should have, given what the other one has. A sign-out counts for the account it was from, on both;
 * two different accounts stay as they are.
 */
export function merge(kind: Kind, mine: Entry, theirs: Entry): Entry {
  const out = (mine.out?.at ?? -1) >= (theirs.out?.at ?? -1) ? mine.out : theirs.out
  const left = (e: Entry, o: Entry['out']) => !!o && o.account === e.account && o.at > e.since
  let pick: Entry
  if (mine.value && theirs.value) {
    if (mine.account !== theirs.account) pick = left(mine, theirs.out) ? theirs : mine
    else {
      const last = mine.at === theirs.at ? (canon(mine.value) === canon(theirs.value) ? mine : join(kind, mine, theirs)) : mine.at > theirs.at ? mine : theirs
      pick = { ...last, since: Math.max(mine.since, theirs.since) }
    }
  } else if (mine.value) pick = left(mine, theirs.out) ? { ...theirs } : mine
  // Signed out here after the other side signed in: the person meant it, whichever account that was.
  else if (theirs.value) pick = mine.out && mine.out.at > theirs.since ? mine : theirs
  else pick = mine
  return { ...pick, out }
}

/** What the other side sent, if it has the right shape. */
export function readEntry(kind: Kind, raw: unknown): Entry | null {
  const e = raw as Entry | null
  if (!e || typeof e !== 'object' || typeof e.since !== 'number' || typeof e.at !== 'number') return null
  const account = accountOf(kind, e.value)
  if (e.value && !account) return null
  const out = e.out && typeof e.out.account === 'string' && typeof e.out.at === 'number' ? { account: e.out.account, at: e.out.at } : null
  return { value: account ? e.value : null, account, since: e.since, at: e.at, out }
}
