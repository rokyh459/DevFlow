import { repo } from './account'

/** What a repo is called now. GitHub answers to its old names too, and a folder keeps the one it was cloned by. */
const names = new Map<string, Promise<string>>()
function nameNow(name: string, ask: (name: string) => Promise<{ fullName: string }>) {
  const key = name.toLowerCase()
  if (!names.has(key)) names.set(key, ask(name).then(r => r.fullName, () => { names.delete(key); return name })) // not seen or offline: by its name alone
  return names.get(key)!
}
/** Whether two names are one repo, also when it was renamed or moved. */
export async function sameRepo(a: string, b: string, ask: (name: string) => Promise<{ fullName: string }> = repo): Promise<boolean> {
  if (a.toLowerCase() === b.toLowerCase()) return true
  const [x, y] = await Promise.all([nameNow(a, ask), nameNow(b, ask)])
  return x.toLowerCase() === y.toLowerCase()
}
