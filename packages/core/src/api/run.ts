import type { Collection } from '../model/schemas'
import { readyAuth } from './auth'
import { changeApi, loadApi, sendRequest, variablesOf, type ApiAnswer, type ApiSettings } from './client'
import { authOf, SECRET, toWire, type RequestDraft, type WireRequest } from './request'
import { runScript, type Change, type Log, type ScriptInput, type TestResult } from './script'
import { layered, type Variable } from './variables'

/** One request from start to end, for the page and for a run of a collection: scripts before, sign-in, sending, scripts after. */
export interface Outcome {
  answer?: ApiAnswer; error?: string
  tests: TestResult[]; logs: Log[]
  /** As it went out, once it did. */
  wire?: WireRequest
  next?: string | null; skipped?: boolean
}
export interface RunAs { name: string; id: string; /** The nearest first. */ folders: Collection[]; data?: Record<string, string>; iteration?: number; iterations?: number }

const object = (list: Variable[]) => Object.fromEntries([...list].reverse().map(v => [v.name, v.value]))
/** What a script changed, in the settings. Without an environment it goes to the variables of all of them. */
export function applyChanges(s: ApiSettings, changes: Change[], root: string | undefined): ApiSettings {
  const put = (list: Variable[], c: Change): Variable[] => {
    if (c.value === null) return list.filter(v => v.name !== c.name)
    const value = c.value
    return list.some(v => v.name === c.name) ? list.map(v => (v.name === c.name ? { ...v, value } : v)) : [...list, { name: c.name, value, ...(SECRET.test(c.name) ? { secret: true } : {}) }]
  }
  for (const c of changes) {
    if (c.scope === 'collection' && root) s = { ...s, folders: { ...s.folders, [root]: put(s.folders?.[root] ?? [], c) } }
    else if (c.scope === 'environment' && s.environments.some(e => e.id === s.active)) s = { ...s, environments: s.environments.map(e => (e.id === s.active ? { ...e, vars: put(e.vars, c) } : e)) }
    else s = { ...s, shared: put(s.shared, c) }
  }
  return s
}

export async function runRequest(r: RequestDraft, as: RunAs): Promise<Outcome> {
  const out: Outcome = { tests: [], logs: [] }, root = as.folders.at(-1)?.id, outer = [...as.folders].reverse(), data = as.data ?? {}
  let settings = await loadApi(), local: Record<string, string> = {}
  const vars = () => layered(Object.entries({ ...data, ...local }).map(([name, value]) => ({ name, value })), variablesOf(settings, as.folders))
  const script = async (code: string, eventName: ScriptInput['about']['eventName'], where: string) => {
    const env = settings.environments.find(e => e.id === settings.active)
    const got = await runScript({
      code, about: { eventName, iteration: as.iteration ?? 0, iterationCount: as.iterations ?? 1, requestName: as.name, requestId: as.id },
      vars: { environment: object(env?.vars ?? []), environmentName: env?.name ?? '', globals: object(settings.shared), collection: object(layered(...as.folders.map(f => [...(settings.folders?.[f.id] ?? []), ...f.vars]))), data, local },
      request: { method: r.method, url: r.url, headers: r.headers.filter(h => h.on && h.name).map(h => [h.name, h.value]), body: r.body },
      ...(out.answer ? { response: { status: out.answer.status, statusText: out.answer.statusText, headers: out.answer.headers, ms: out.answer.ms, size: out.answer.size, text: out.answer.text } } : {}),
      cookies: Object.fromEntries((settings.cookies ?? []).filter(c => { try { const h = new URL(out.answer?.url ?? '').hostname; return h === c.domain || h.endsWith(`.${c.domain}`) } catch { return false } }).map(c => [c.name, c.value])),
    }, l => out.logs.push(l), q => sendRequest(q))
    local = got.local
    if (got.changes.length) settings = await changeApi(s => applyChanges(s, got.changes, root))
    out.tests.push(...got.tests)
    if (got.next !== undefined) out.next = got.next
    if (got.error) { out.logs.push({ level: 'error', text: `${where}: ${got.error}` }); throw new Error(`${where} stopped with an error. ${got.error}`) }
    if (eventName === 'prerequest') {
      const was = r.headers.filter(h => h.on && h.name)
      const same = got.request.headers.length === was.length && got.request.headers.every(([k, v], i) => was[i].name === k && was[i].value === v)
      r = { ...r, url: got.request.url, body: got.request.body, ...(same ? {} : { headers: got.request.headers.map(([name, value]) => ({ name, value, on: true })) }) }
      if (got.skipped) out.skipped = true
    }
  }
  try {
    for (const [code, name] of [...outer.map(f => [f.pre, f.title]), [r.pre, '']]) if (code.trim()) { await script(code, 'prerequest', name ? `The script before each request of ${name}` : 'The script before the request'); if (out.skipped) return out }
    const auth = await readyAuth(authOf(r.auth, as.folders), vars()), { wire, missing } = toWire(r, vars(), auth)
    if (!wire.url) throw new Error('The request has no address.')
    if (missing.length) throw new Error(`${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no value.`)
    out.wire = wire
    // Read again: a script's own requests can take a while.
    out.answer = await sendRequest(r.settings.cookies ? { ...wire, cookies: (await loadApi()).cookies ?? [] } : wire)
    const jar = out.answer.cookies
    if (jar && JSON.stringify(jar) !== JSON.stringify(settings.cookies ?? [])) settings = await changeApi(s => ({ ...s, cookies: jar }))
    for (const [code, name] of [...outer.map(f => [f.post, f.title]), [r.post, '']]) if (code.trim()) await script(code, 'test', name ? `The script after each request of ${name}` : 'The script after the request').catch((e: Error) => { out.tests.push({ name: name ? `Script of ${name}` : 'Script', ok: false, error: e.message, skipped: false }) })
  } catch (e) { out.error = (e as Error).message }
  return out
}
