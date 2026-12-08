import { monotonicFactory } from 'ulid'

const next = monotonicFactory()

/** New record id. ULIDs sort by creation time and never collide across devices. */
export const newId = (time?: number) => next(time)

/** Short human key, e.g. DF-7K2Q. Uses the random tail of the ULID, so it is stable and device-independent. */
export const displayKey = (workspaceKey: string | undefined, id: string) =>
  `${workspaceKey || 'DF'}-${id.slice(-4)}`

export const nowIso = () => new Date().toISOString()

/** Derive a workspace key from its name: "Dev Flow" -> "DF", "personal" -> "PER". */
export const keyFromName = (name: string) => {
  const words = name.trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean)
  if (!words.length) return 'WS'
  const key = words.length > 1 ? words.map(w => w[0]).join('') : words[0].slice(0, 3)
  return /^[A-Z]/.test(key) ? key.slice(0, 5) : `W${key}`.slice(0, 5)
}
