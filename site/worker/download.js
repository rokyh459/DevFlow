import { apkName } from './apk.js'

// POST /api/download { email, pick, updates, company }
// Saves the email, then answers with where the picked download is: a file in the latest GitHub release, the APK in the
// repo's downloads/ folder, the Chrome Web Store, or (when the release has no such file yet) the release page itself.

const PICKS = {
  extension: { label: 'Chrome extension', match: [/extension.*\.zip$/i, /chrome.*\.zip$/i, /\.zip$/i] },
  windows: { label: 'Windows installer', match: [/setup\.exe$/i, /\.exe$/i, /\.msi$/i] },
  'windows-msi': { label: 'Windows MSI', match: [/\.msi$/i] },
  'linux-appimage': { label: 'Linux AppImage', match: [/\.appimage$/i] },
  'linux-deb': { label: 'Debian and Ubuntu', match: [/\.deb$/i] },
  'linux-rpm': { label: 'Fedora and openSUSE', match: [/\.rpm$/i] },
  android: { label: 'Android APK', match: [/\.apk$/i] },
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export async function onRequestPost({ request, env }) {
  let body
  try { body = await request.json() } catch { return json({ error: 'Send the form as JSON.' }, 400) }

  const email = String(body.email ?? '').trim().toLowerCase()
  const pick = String(body.pick ?? '')
  // `company` is a field people never see: only a bot fills it in. Answer as if it worked.
  if (body.company) return json({ url: releasePage(env), kind: 'page' })
  if (!EMAIL.test(email) || email.length > 254) return json({ error: 'That email address doesn’t look right.' }, 422)
  if (!PICKS[pick]) return json({ error: 'Pick a download.' }, 422)

  const now = new Date().toISOString()
  const updates = body.updates ? 1 : 0
  const country = request.cf?.country ?? null
  try {
    await env.DB.prepare(
      `INSERT INTO signups (email, first_seen, last_seen, first_pick, last_pick, downloads, updates, country)
       VALUES (?1, ?2, ?2, ?3, ?3, 1, ?4, ?5)
       ON CONFLICT(email) DO UPDATE SET last_seen = ?2, last_pick = ?3, downloads = downloads + 1,
         updates = MAX(updates, ?4), country = COALESCE(?5, country)`,
    ).bind(email, now, pick, updates, country).run()
  } catch (err) {
    console.error('Saving the signup failed', err)
    return json({ error: 'We couldn’t save that just now. Try again in a minute.' }, 503)
  }

  return json(await resolve(pick, env, new URL(request.url).origin))
}

export function onRequest() {
  return json({ error: 'Use POST.' }, 405)
}

async function resolve(pick, env, origin) {
  if (pick === 'extension' && env.CHROME_WEB_STORE_URL) return { url: env.CHROME_WEB_STORE_URL, kind: 'store' }
  // The APK is a file in the repo, not in a release: a release with only an APK would hide the other downloads.
  if (pick === 'android' && env.ANDROID_APK) {
    const name = apkName(env)
    return { url: `${origin}/download/${name}`, kind: 'file', name, version: name.match(/\d+(?:\.\d+)+/)?.[0] ?? null }
  }
  const release = await latestRelease(env)
  const assets = release?.assets ?? []
  for (const pattern of PICKS[pick].match) {
    const asset = assets.find((a) => pattern.test(a.name))
    if (asset) return { url: asset.browser_download_url, kind: 'file', name: asset.name, version: release.tag_name }
  }
  return { url: release?.html_url ?? releasePage(env), kind: 'page', version: release?.tag_name ?? null }
}

// The latest release, from GitHub's API, kept for ten minutes so a busy day stays inside GitHub's limits.
async function latestRelease(env) {
  const api = `https://api.github.com/repos/${env.GITHUB_REPO}/releases/latest`
  const cache = caches.default
  const key = new Request(api)
  let res = await cache.match(key)
  if (!res) {
    const headers = { accept: 'application/vnd.github+json', 'user-agent': 'devflow-site' }
    if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`
    try {
      res = await fetch(api, { headers })
    } catch {
      return null
    }
    if (!res.ok) return null
    res = new Response(res.body, res)
    res.headers.set('cache-control', 'public, max-age=600')
    await cache.put(key, res.clone())
  }
  return res.json()
}

function releasePage(env) {
  return `https://github.com/${env.GITHUB_REPO}/releases/latest`
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}
