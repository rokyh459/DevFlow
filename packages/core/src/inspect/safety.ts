import { cleanUrl } from '../bug/report'
import type { Found, Place, Weight } from './found'

/** What the script in the page reads (modules/inspect/ui/measure.ts). */
export interface SafetyFacts {
  url: string
  /** Also true for a site on this computer, which nobody listens in on. */
  secure: boolean
  /** What the page loads or sends with http://. */
  plain: { url: string; at: string }[]
  /** The names of the cookies that scripts can read, never what is in them. */
  cookies: string[]
  /** It has a Content-Security-Policy in a `<meta>`. */
  policy: boolean
}
/** By its name: a cookie that says who somebody is. One against forged requests is meant to be read by scripts. */
const SIGN_IN = /(^|[-_.])(sess(ion)?(id)?|sid|auth|jwt|(access|refresh|id)?[-_.]?token|remember(me)?|login)($|[-_.\d])|sess(ion)?id$/i
const FORGERY = /[cx]srf/i

export function checkSafety(p: SafetyFacts, headers: Pick<Headers, 'get'> | null): Found[] {
  const out: Found[] = [], https = p.url.startsWith('https:')
  const say = (id: string, weight: Weight, title: string, fix: string, places: Place[] = []) => out.push({ id: `safety.${id}`, area: 'safety', weight, title, fix, places })
  if (!p.secure) say('http', 3, 'The page isn’t encrypted', 'Send it over https, and lead http:// addresses there. On http, others on the network can read and change it.')
  if (https && p.plain.length) say('plain', 2, 'Parts of the page aren’t encrypted', 'Write https:// in these addresses.', p.plain.map(x => ({ at: [x.at], note: cleanUrl(x.url).slice(0, 300) })))
  const names = p.cookies.filter(n => SIGN_IN.test(n) && !FORGERY.test(n))
  const closed = 'Set it with `HttpOnly; Secure; SameSite=Lax`, so a bad script can’t take it.'
  if (names.length) say('cookies', 2, 'Scripts can read what looks like a sign-in cookie', closed, names.map(n => ({ at: [], note: n.slice(0, 100) })))
  if (headers) {
    const policy = headers.get('content-security-policy') ?? ''
    const lacks = [
      !headers.get('x-frame-options') && !/frame-ancestors/i.test(policy) && 'X-Frame-Options: SAMEORIGIN, so no other site can show this page inside its own',
      https && !headers.get('strict-transport-security') && 'Strict-Transport-Security: max-age=31536000, so browsers always use https',
      headers.get('x-content-type-options')?.toLowerCase() !== 'nosniff' && 'X-Content-Type-Options: nosniff, so a file is only used as what it is',
      !policy && !p.policy && 'Content-Security-Policy, which says where scripts may come from',
    ].filter(x => typeof x === 'string')
    if (lacks.length) say('headers', 1, 'Security headers are missing', 'Have the server send these with the page.', lacks.map(note => ({ at: [], note })))
  }
  return out
}
