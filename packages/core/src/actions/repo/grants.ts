/* ─────────────── The gate ─────────────── */

export const GRANT_MS = 3_600_000
export const APPROVAL_MS = 30 * 60_000
export interface Grant { projectId: string; repo: string; action: string; until: number }

/** Permissions live in session storage: they end with the hour, or when the browser closes. */
const memory: { grants: Grant[] } = { grants: [] }
const session = () => (typeof chrome !== 'undefined' ? chrome.storage?.session : undefined)
export async function listGrants(): Promise<Grant[]> {
  const all = session() ? ((await session()!.get('grants')).grants as Grant[] | undefined) ?? [] : memory.grants
  return all.filter(g => g.until > Date.now())
}
export async function setGrants(grants: Grant[]) {
  if (session()) await session()!.set({ grants })
  else memory.grants = grants
}
