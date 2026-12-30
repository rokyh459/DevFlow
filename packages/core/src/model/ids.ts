import { monotonicFactory } from 'ulid'

const next = monotonicFactory()

/** New record id. ULIDs sort by creation time and never collide across devices. */
export const newId = (time?: number) => next(time)

export const nowIso = () => new Date().toISOString()

/** A project key from its name: "Dev Flow" -> "DF", "personal" -> "PER". */
export const keyFromName = (name: string) => {
  const words = name.trim().toUpperCase().replace(/[^A-Z0-9 -]/g, '').split(/[\s-]+/).filter(Boolean)
  if (!words.length) return 'PRJ'
  const key = words.length > 1 ? words.map(w => w[0]).join('') : words[0].slice(0, 3)
  return (/^[A-Z]/.test(key) ? key : `P${key}`).slice(0, 5)
}

/** The first free key: DF, DF2, DF3… */
export const uniqueKey = (wanted: string, taken: Iterable<string>) => {
  const used = new Set(taken)
  if (!used.has(wanted)) return wanted
  for (let n = 2; ; n++) {
    const key = `${wanted.slice(0, 5 - String(n).length)}${n}`
    if (!used.has(key)) return key
  }
}

/** A branch name for a task: "df-12-fix-login". The key in it is what links the branch back. */
export const branchName = (taskKey: string, title: string) => {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
  return `${taskKey.toLowerCase()}${slug ? `-${slug}` : ''}`
}
