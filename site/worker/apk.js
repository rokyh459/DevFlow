// GET /download/<name>.apk: the Android app, from the repo's downloads/ folder.
// GitHub sends the file as application/octet-stream with no file name, and a phone's browser may then finish the
// download without knowing it is an app. Here it goes out as an Android app with its name. It is passed on as it comes:
// too big for the Worker's own assets (25 MB), and ranges are kept so a download can be paused and continued.

const TYPE = 'application/vnd.android.package-archive'
const PASSED = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']

export const apkName = (env) => env.ANDROID_APK.split('/').pop()

async function serve({ request, env }) {
  if (!env.ANDROID_APK) return new Response('Not found\n', { status: 404 })
  const { origin, pathname } = new URL(request.url)
  const name = apkName(env), path = `/download/${name}`
  // A link to an older version gets the current one
  if (pathname !== path) return Response.redirect(origin + path, 302)

  const source = `https://raw.githubusercontent.com/${env.GITHUB_REPO}/main/${env.ANDROID_APK}`
  const ask = new Headers({ 'accept-encoding': 'identity' })
  for (const h of ['range', 'if-range', 'if-none-match']) if (request.headers.has(h)) ask.set(h, request.headers.get(h))
  let res
  try { res = await fetch(source, { method: request.method, headers: ask }) } catch { return Response.redirect(source, 302) }
  if (![200, 206, 304, 416].includes(res.status)) {
    console.error('GitHub answered', res.status, 'for', source)
    return Response.redirect(source, 302)
  }

  const headers = new Headers({ 'cache-control': 'public, max-age=300, no-transform', 'x-content-type-options': 'nosniff' })
  for (const h of PASSED) if (res.headers.has(h)) headers.set(h, res.headers.get(h))
  if (res.status === 200 || res.status === 206) {
    headers.set('content-type', TYPE)
    headers.set('content-disposition', `attachment; filename="${name}"`)
  }
  return new Response(res.body, { status: res.status, headers })
}

export const onRequestGet = serve
export const onRequestHead = serve
export const onRequest = () => new Response('Method not allowed\n', { status: 405, headers: { allow: 'GET, HEAD' } })
