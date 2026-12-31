import { newEnvironment, type Environment } from './client'
import { fromCurl, fromOpenApi } from './import'
import { pairsFrom } from './params'
import type { PostmanFile } from './postman/file'
import { blankFolder, fromPostman, fromPostmanEnvironment, isEnvironment, isPostman, type FolderDraft } from './postman'
import { draftOf, SECRET, type RequestDraft } from './request'

/** What a text or a file is, before anything of it is saved. */
export type Found =
  | { kind: 'request'; request: RequestDraft }
  | { kind: 'address'; url: string }
  | { kind: 'environment'; environment: Environment }
  /** `left`: what isn't taken over, in words. */
  | { kind: 'collection'; from: 'Postman' | 'OpenAPI'; folder: FolderDraft; left: string[] }

const DOTENV = /^\s*(?:(?:export\s+)?[A-Za-z_]\w*\s*=.*|#.*)?$/
export const hasScripts = (f: FolderDraft): boolean => !!(f.pre.trim() || f.post.trim()) || f.requests.some(r => r.pre.trim() || r.post.trim()) || f.folders.some(hasScripts)
export const countFolders = (f: FolderDraft): number => f.folders.reduce((n, x) => n + 1 + countFolders(x), 0)

/** `name`: of its file; `at`: the address it came from. Throws in plain words when it is none of them. */
export function detect(text: string, { name = '', at = '' } = {}): Found {
  const t = text.trim(), curl = fromCurl(t)
  if (curl) return { kind: 'request', request: curl }
  if (/^curl\b/.test(t)) throw new Error('This cURL command has no address in it.')
  if (/^https?:\/\/\S+$/i.test(t)) return { kind: 'address', url: t }
  let doc: PostmanFile | null = null
  if (t.startsWith('{')) try { doc = JSON.parse(t) } catch { throw new Error('This JSON can’t be read. Part of it may be missing.') }
  if (doc && isEnvironment(doc)) return { kind: 'environment', environment: fromPostmanEnvironment(doc) }
  if (doc && isPostman(doc)) return { kind: 'collection', from: 'Postman', ...fromPostman(doc) }
  if (!doc && /=/.test(t) && t.split('\n').every(l => DOTENV.test(l))) {
    const vars = pairsFrom(t)
    if (vars) return { kind: 'environment', environment: newEnvironment(/^\.env\.(.+)$/.exec(name)?.[1] ?? 'Environment', vars.map(v => ({ name: v.name, value: v.value, ...(SECRET.test(v.name) ? { secret: true } : {}) }))) }
  }
  const api = fromOpenApi(t), tags = [...new Set(api.requests.map(r => r.tag).filter(Boolean))]
  // Its server can be given from where the file is.
  let base = api.baseUrl
  if (at && !/^[a-z][a-z\d+.-]*:/i.test(base)) base = new URL(base || '/', at).href.replace(/\/$/, '')
  return {
    kind: 'collection', from: 'OpenAPI', left: api.more ? [`${api.more} more request${api.more === 1 ? '' : 's'}`] : [],
    folder: { ...blankFolder(api.name), vars: base ? [{ name: 'base_url', value: base }] : [], folders: tags.map(tag => ({ ...blankFolder(tag), requests: api.requests.filter(r => r.tag === tag).map(r => draftOf(r)) })), requests: api.requests.filter(r => !r.tag).map(r => draftOf(r)) },
  }
}
