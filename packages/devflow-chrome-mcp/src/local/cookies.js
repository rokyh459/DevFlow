/**
 * The cookies of the API page. The page keeps them (sealed, on this computer) and sends them along; every answer on the way,
 * redirects too, can add to them, so they are worked out here.
 * One is { name, value, domain, path, expires (ms, or null for as long as it is kept), secure, httpOnly, hostOnly }.
 */
const ip = host => /^[\d.]+$|:/.test(host)
const under = (host, domain) => host === domain || (host.endsWith(`.${domain}`) && !ip(host))
const inPath = (path, of) => path === of || (path.startsWith(of) && (of.endsWith('/') || path[of.length] === '/'))
const local = host => /^(localhost|.+\.localhost|127(\.\d+){3}|\[?::1\]?)$/.test(host)

/** The Cookie header for an address, or ''. The longest path first, as browsers send them. */
export function cookiesFor(jar, url, now = Date.now()) {
  const host = url.hostname.toLowerCase()
  return jar.filter(c => (c.hostOnly ? host === c.domain : under(host, c.domain)) && inPath(url.pathname, c.path) && (!c.secure || url.protocol === 'https:' || local(host)) && (c.expires == null || c.expires > now))
    .sort((a, b) => b.path.length - a.path.length).map(c => `${c.name}=${c.value}`).join('; ')
}

/** The jar after an answer's Set-Cookie headers. One that has run out takes the old one away. */
export function takeCookies(jar, url, headers, now = Date.now()) {
  let next = jar
  const host = url.hostname.toLowerCase()
  for (const [k, line] of headers) {
    if (k.toLowerCase() !== 'set-cookie') continue
    const [first, ...rest] = String(line).split(';'), eq = first.indexOf('=')
    if (eq < 1) continue
    const says = {}
    for (const part of rest) { const at = part.indexOf('='); says[(at < 0 ? part : part.slice(0, at)).trim().toLowerCase()] = at < 0 ? '' : part.slice(at + 1).trim() }
    const asked = (says.domain ?? '').replace(/^\./, '').toLowerCase()
    // A server speaks for its own name and those above it, never for a whole ending like "com" or for somebody else.
    if (asked && asked !== host && (!asked.includes('.') || !under(host, asked))) continue
    const age = says['max-age'] !== undefined && /^-?\d+$/.test(says['max-age']) ? now + Number(says['max-age']) * 1000 : says.expires ? Date.parse(says.expires) : NaN
    const c = {
      name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim(), domain: asked || host, hostOnly: !asked,
      path: says.path?.startsWith('/') ? says.path : url.pathname.slice(0, Math.max(1, url.pathname.lastIndexOf('/'))),
      expires: Number.isNaN(age) ? null : age, secure: says.secure !== undefined, httpOnly: says.httponly !== undefined,
    }
    next = next.filter(o => !(o.name === c.name && o.domain === c.domain && o.path === c.path))
    if (c.expires == null || c.expires > now) next = [...next, c]
  }
  return next
}
