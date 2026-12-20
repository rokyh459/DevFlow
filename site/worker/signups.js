// GET /api/signups with `Authorization: Bearer <ADMIN_TOKEN>`: every signup as CSV, newest first.
//   curl -H "Authorization: Bearer $TOKEN" https://<site>/api/signups > signups.csv

export async function onRequestGet({ request, env }) {
  const token = env.ADMIN_TOKEN
  const given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token || !(await same(given, token))) return new Response('Not allowed.\n', { status: 401 })

  const { results } = await env.DB.prepare('SELECT * FROM signups ORDER BY last_seen DESC').all()
  const cols = ['email', 'first_seen', 'last_seen', 'first_pick', 'last_pick', 'downloads', 'updates', 'country']
  const cell = (v) => {
    const s = v == null ? '' : String(v)
    // Quote everything, and keep spreadsheets from reading a cell as a formula.
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`
  }
  const csv = [cols.join(','), ...results.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n'
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="devflow-signups.csv"',
      'cache-control': 'no-store',
    },
  })
}

// Compares in constant time, by comparing digests.
async function same(a, b) {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))))
  const u = new Uint8Array(x), v = new Uint8Array(y)
  let diff = 0
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i]
  return diff === 0
}
