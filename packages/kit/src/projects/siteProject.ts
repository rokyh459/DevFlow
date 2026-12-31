/** The project the last thing from a website went to: the next one is most likely the same. In this browser only. */
const LAST = 'devflow-bug-projects'
const all = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST) ?? '{}') } catch { return {} } }
export const projectOfSite = (site: string): string | null => all()[site] ?? null
export const rememberSite = (site: string, projectId: string | null) => { if (site && projectId) localStorage.setItem(LAST, JSON.stringify({ ...all(), [site]: projectId })) }
