import { ActionError, type ActionContext } from '../actions/registry'
import { parseRepo } from '../github/types'
import { environmentsOf, isProduction, type Env } from '../model/environments'
import type { AnyRecord, Fields } from '../model/schemas'

export const PLATFORMS = ['Vercel', 'Netlify', 'Cloudflare', 'GitHub Pages', 'AWS', 'Google Cloud', 'Azure', 'Firebase', 'Supabase', 'Railway', 'Render', 'Fly.io', 'Heroku', 'DigitalOcean',
  'Hetzner', 'Docker', 'Kubernetes', 'App Store', 'Google Play', 'Chrome Web Store', 'Own server'] as const

/** On this computer or in its own network: only there does it answer. */
export const isLocal = (address: string) =>
  /^(\w+:\/\/)?(localhost|[\w-]+\.local(host)?|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(address)

/** With what is left out put in, or why it can't be opened. A password in it would be in the backup for all to read. */
export function addressOf(text: string): string {
  const said = text.trim()
  if (!said) return ''
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(said) ? said : `${isLocal(said) ? 'http' : 'https'}://${said}`
  let url: URL
  try { url = new URL(full) } catch { throw new ActionError(`“${said}” isn’t an address.`) }
  if (!/^https?:$/.test(url.protocol)) throw new ActionError('An address starts with http:// or https://.')
  if (url.username || url.password) throw new ActionError('This address has a password in it. Leave it out here.')
  return full
}

/** Also from its address on GitHub. */
function repoOf(text: string): string {
  const repo = parseRepo(text)
  if (!repo) throw new ActionError(`“${text}” isn’t a repo. Use owner/name.`)
  return repo
}

/** What a place or a deploy has to keep to, when it is made and when it changes. */
export async function checkDeployment(type: 'place' | 'deploy', ctx: ActionContext, input: Fields, before?: AnyRecord): Promise<Fields> {
  const next = { ...input, ...(input.url === undefined ? {} : { url: addressOf(input.url) }), ...(input.repo ? { repo: repoOf(input.repo) } : {}) }, projectId = before?.projectId ?? input.projectId!
  if (type === 'place' && (!before || input.environment)) {
    const environment = input.environment ?? 'production', envs = environmentsOf(await ctx.need('project', projectId))
    if (!envs.some(e => e.id === environment)) throw new ActionError(`This project has no environment “${environment}”. Use: ${envs.map(e => e.id).join(', ')}.`)
  }
  if (type === 'deploy' && input.placeId && (await ctx.need('place', input.placeId)).projectId !== projectId) throw new ActionError('That place belongs to another project.')
  return next
}

/** The environment a name on GitHub most likely means. */
export function envFor(github: string, envs: readonly Env[]): Env | undefined {
  const name = github.toLowerCase(), kind = [/prod|live|pages/, /stag|preview|test/, /dev|local/].find(r => r.test(name))
  return envs.find(e => e.name.toLowerCase() === name) ?? (kind && envs.find(e => kind.test(`${e.id} ${e.name}`.toLowerCase()) || (kind.test('prod') && isProduction(e))))
}
/** Who made a deployment there says what it runs on. */
export function platformFor(creator: string | null, github: string): string {
  const who = creator?.toLowerCase() ?? ''
  return github === 'github-pages' ? 'GitHub Pages' : PLATFORMS.find(p => who.startsWith(p.toLowerCase().split(/[ .]/)[0])) ?? ''
}
