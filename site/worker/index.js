// DevFlow's website as a Cloudflare Worker: the built page (dist/) is served as static assets, and the worker
// answers only /api/* (the email step before a download, and the list of emails for the admin) and /download/* (the APK).
import * as apk from './apk.js'
import * as download from './download.js'
import * as signups from './signups.js'

const ROUTES = { '/api/download': download, '/api/signups': signups }

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    const route = pathname.startsWith('/download/') ? apk : ROUTES[pathname]
    if (!route) return env.ASSETS.fetch(request)

    // A few tries a minute for each visitor is plenty for a person, and too few for a script.
    if (pathname === '/api/download' && env.LIMIT) {
      const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })
      if (!success) return Response.json({ error: 'Too many tries. Wait a minute and try again.' }, { status: 429 })
    }

    // The handlers keep the Pages Functions shape: onRequestPost, onRequestGet, then onRequest for the rest.
    const method = request.method.charAt(0) + request.method.slice(1).toLowerCase()
    const handler = route[`onRequest${method}`] ?? route.onRequest
    if (!handler) return new Response('Method not allowed', { status: 405, headers: { allow: Object.keys(route).filter((k) => k !== 'onRequest').map((k) => k.slice(9).toUpperCase()).join(', ') } })
    return handler({ request, env, waitUntil: (p) => ctx.waitUntil(p) })
  },
}
