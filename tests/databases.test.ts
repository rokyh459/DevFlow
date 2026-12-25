import { describe, expect, it, vi } from 'vitest'
import { connectFound, fromFound, linkFound, placeKey, projectsAt, type DbServer, type FoundServer, type SchemaTable } from '../src/core/databases/client'
import { connectionUrl, envLines, parseUrl, terminalCommand } from '../src/core/databases/url'
import { addCommand, insertsOf, jsonOf, parseCsv, patternOf, plainJson, words } from '../src/features/databases/text'
import { quick, spread } from '../src/features/databases/diagram/layout'
import { crowded } from '../src/features/databases/diagram/place'
import { modelOf, shapeOf, WIDTH } from '../src/features/databases/diagram/model'

const found = (over: Partial<FoundServer> = {}): FoundServer => ({ engine: 'postgres', host: '127.0.0.1', port: 5433, version: '17', label: 'shop-db', source: 'docker', container: 'shop-db', running: true, user: 'app', password: 'one', database: 'shop', ...over })
const saved = (over: Partial<DbServer> = {}): DbServer => ({ ...fromFound(found()), id: 'a', createdAt: '', auto: true, ...over })
const scan = { auto: true, ignored: [] as string[] }

describe('what a scan connects', () => {
  it('adds a running container, and not a stopped one or one without a port', async () => {
    const { added } = await connectFound([], [found(), found({ container: 'b', port: 1, running: false }), found({ container: 'c', port: null })], scan, async () => true)
    expect(added).toEqual([expect.objectContaining({ name: 'shop-db', port: 5433, password: 'one', auto: true })])
  })
  it('follows a container it added to its new port and password, and leaves one edited by hand alone', async () => {
    const now = found({ port: 5599, password: 'two' })
    expect((await connectFound([saved()], [now], scan, async () => true)).moved).toEqual([expect.objectContaining({ id: 'a', port: 5599, password: 'two' })])
    expect(await connectFound([saved({ auto: false })], [now], scan, async () => true)).toEqual({ added: [], moved: [] })
  })
  it('adds something on a port only when the usual sign-in works', async () => {
    const port = found({ source: 'port', container: undefined }), opens = vi.fn(async () => false)
    expect((await connectFound([], [port], scan, opens)).added).toEqual([])
    expect(opens).toHaveBeenCalledTimes(1)
    expect((await connectFound([], [port], scan, async () => true)).added).toHaveLength(1)
  })
  it('does not bring back what was removed, or add anything when turned off', async () => {
    expect((await connectFound([], [found()], { auto: true, ignored: [placeKey(found())] }, async () => true)).added).toEqual([])
    expect((await connectFound([], [found()], { auto: false, ignored: [] }, async () => true)).added).toEqual([])
  })
})

describe('what a project’s own containers are put in', () => {
  const folders = { shop: '/code/shop', same: '/code/shop', all: '/code', other: '/code/shopping' }, mine = found({ dir: '/code/shop/docker' })
  it('is the project with the nearest folder around the Compose file', () => {
    expect(projectsAt('/code/shop/docker', folders)).toEqual(['shop', 'same'])
    expect(projectsAt('/code/shopping', folders)).toEqual(['other'])
    expect(projectsAt('/elsewhere', folders)).toEqual([])
    expect(projectsAt('C:\\code\\shop\\db', { win: 'C:\\code\\shop' })).toEqual(['win'])
  })
  it('is only done for what runs, once, and never against the person', () => {
    const one = { shop: '/code/shop' }, link = [{ server: 'a', project: 'shop' }]
    expect(linkFound([saved()], [mine], one, scan)).toEqual(link)
    expect(linkFound([saved({ auto: false })], [mine], one, scan)).toEqual(link)
    expect(linkFound([saved()], [{ ...mine, running: false }], one, scan)).toEqual([])
    expect(linkFound([saved()], [found()], one, scan)).toEqual([])
    expect(linkFound([saved({ projects: ['shop'] })], [mine], one, scan)).toEqual([])
    expect(linkFound([saved()], [mine], one, { ...scan, auto: false })).toEqual([])
    expect(linkFound([saved()], [mine], one, { ...scan, apart: ['shop|container:shop-db'] })).toEqual([])
  })
})

describe('connection URLs', () => {
  it.each([
    ['postgresql://me:p%40ss@db.example.com:6543/app?sslmode=require', { engine: 'postgres', host: 'db.example.com', port: 6543, user: 'me', password: 'p@ss', database: 'app', tls: 'require' }],
    ['DATABASE_URL="mysql://root:x@localhost/shop"', { engine: 'mysql', host: 'localhost', port: 3306, database: 'shop', tls: '' }],
    ['mongodb+srv://u:p@cluster.mongodb.net/app?authSource=admin', { engine: 'mongodb', srv: true, database: 'admin', tls: 'require' }],
    ['rediss://:secret@cache:6380/2', { engine: 'redis', user: '', password: 'secret', port: 6380, tls: 'require' }],
    ['https://s3.example.com/uploads', { engine: 's3', port: 443, tls: 'verify', bucket: 'uploads' }],
  ])('reads %s', (url, want) => expect(parseUrl(url)).toMatchObject(want))
  it('refuses what it does not know', () => { expect(parseUrl('ftp://x')).toBeNull(); expect(parseUrl('hello')).toBeNull() })
  it('reads back what it writes, signs and all', () => {
    for (const engine of ['postgres', 'mysql', 'mongodb', 'redis'] as const) {
      const s = saved({ engine, user: 'a:b', password: 'p/@#?', database: engine === 'mongodb' ? 'admin' : engine === 'redis' ? '' : 'my db' })
      expect(parseUrl(connectionUrl(s))).toMatchObject({ engine, user: 'a:b', password: 'p/@#?', host: '127.0.0.1', port: 5433, database: s.database })
    }
  })
  it('quotes a password for a shell', () => expect(terminalCommand(saved({ engine: 'mysql', password: "it's; rm" }))).toContain(`MYSQL_PWD='it'\\''s; rm' mysql`))
  it('names the storage variables', () => expect(envLines(saved({ engine: 's3', port: 9000, database: '', bucket: 'b' }))).toContain('S3_ENDPOINT=http://127.0.0.1:9000\nS3_REGION=us-east-1'))
})

describe('files in and out', () => {
  it('reads CSV with quotes, line breaks and other separators', () => {
    expect(parseCsv('\uFEFFid,name\r\n1,"a ""b"", c"\r\n2,"two\nlines"\r\n')).toEqual([['id', 'name'], ['1', 'a "b", c'], ['2', 'two\nlines']])
    expect(parseCsv('a;b\n1;\n')).toEqual([['a', 'b'], ['1', '']])
  })
  it('writes JSON with its types and never rounds a number', () => {
    const columns = [{ name: 'id', type: 'number' as const }, { name: 'ok', type: 'bool' as const }, { name: 'data', type: 'json' as const }]
    expect(JSON.parse(jsonOf(columns, [['5', 't', '{"a":1}'], ['9007199254740993', null, null]]))).toEqual([{ id: 5, ok: true, data: { a: 1 } }, { id: '9007199254740993', ok: null, data: null }])
  })
  it('writes inserts with quotes and backslashes escaped the way the engine reads them', () => {
    const rows = [["it's \\ ok"]], columns = [{ name: 'a', type: 'text' as const }]
    expect(insertsOf('t', columns, rows, n => n, true)).toContain(`'it''s \\\\ ok'`)
    expect(insertsOf('t', columns, rows, n => n, false)).toContain(`'it''s \\ ok'`)
  })
})

describe('documents and keys', () => {
  it('writes plainly only what comes back the same', () => {
    expect(plainJson({ a: { $numberInt: '5' }, b: { $numberDouble: '1.5' }, c: { $numberDouble: '2.0' }, d: { $numberLong: '7' }, e: { $date: { $numberLong: '0' } } }))
      .toEqual({ a: 5, b: 1.5, c: { $numberDouble: '2.0' }, d: { $numberLong: '7' }, e: { $date: '1970-01-01T00:00:00.000Z' } })
  })
  it('splits a command as redis-cli does', () => expect(words(`SET "a key" 'it''s' "line\\n" ''`)).toEqual(['SET', 'a key', 'it', 's', 'line\n', '']))
  it('looks for a word anywhere, and for a pattern as written', () => { expect(patternOf('user')).toBe('*user*'); expect(patternOf('user:*')).toBe('user:*'); expect(patternOf(' ')).toBeUndefined() })
  it('adds to each type', () => { expect(addCommand('zset', 'k', '2', 'm')).toEqual(['ZADD', 'k', '2', 'm']); expect(addCommand('string', 'k', '', 'v')).toEqual(['SET', 'k', 'v']) })
})

describe('the diagram', () => {
  const table = (name: string, to: string[] = [], columns = 5): SchemaTable => ({
    schema: 'public', name, comment: '', uniques: [], foreignKeys: to.map(t => ({ name: `${name}_${t}`, columns: [`${t}_id`], schema: 'public', table: t, targets: ['id'], onUpdate: '', onDelete: '' })),
    columns: [{ name: 'id', type: 'int', nullable: false, primary: true }, ...to.map(t => ({ name: `${t}_id`, type: 'int', nullable: true, primary: false })), ...Array.from({ length: columns }, (_, i) => ({ name: `c${i}`, type: 'text', nullable: true, primary: false }))],
  })
  const overlaps = (m: ReturnType<typeof modelOf>, places: Record<string, [number, number]>) => {
    const all = m.cards.map(c => ({ x: places[c.id][0], y: places[c.id][1], h: c.h })).sort((a, b) => a.x - b.x)
    let n = 0
    all.forEach((a, i) => { for (let j = i + 1; j < all.length && all[j].x < a.x + WIDTH; j++) if (a.y < all[j].y + all[j].h && all[j].y < a.y + a.h) n++ })
    return n
  }
  it('ties a table to the one its key points at, once each when the key is unique', () => {
    const tables = [table('users'), table('posts', ['users']), { ...table('profiles', ['users']), uniques: [['users_id']] }, table('lost', ['nowhere'])]
    const m = modelOf(tables, 'keys')
    expect(m.ties.map(t => [t.from, t.to, t.many])).toEqual([[0, 1, true], [0, 2, false]])
    expect(m.cards[1].shown.map(f => f.name)).toEqual(['id', 'users_id'])
    expect(shapeOf(m, 'keys')).not.toBe(shapeOf(modelOf(tables, 'all'), 'all'))
  })
  it('lays out thousands of tables quickly, none over another, about as wide as a screen', () => {
    const m = modelOf(Array.from({ length: 3000 }, (_, i) => table(`t${i}`, i ? [`t${Math.floor(i / 5)}`] : [], i % 20)), 'all')
    const began = performance.now(), places = spread(m, m.cards.map((_, i) => i)), took = performance.now() - began
    expect(took).toBeLessThan(3000)
    expect(overlaps(m, places)).toBe(0)
    const w = Math.max(...m.cards.map(c => places[c.id][0])) + WIDTH, h = Math.max(...m.cards.map(c => places[c.id][1] + c.h))
    expect(w / h).toBeGreaterThan(0.8)
    expect(w / h).toBeLessThan(3.2)
  })
  it('puts tables that belong together in an area, around the one nearly all of them point at', () => {
    const kinds = ['invoice', 'task', 'mail', 'case', 'video', 'court', 'media', 'sms'], tables = [table('user'), ...kinds.flatMap(k => [table(k, ['user']), ...Array.from({ length: 9 }, (_, i) => table(`${k}_${i}`, i % 2 ? ['user', k] : ['user'])) ])]
    const m = modelOf(tables, 'all'), places = quick(m), at = (n: string) => places[m.cards.find(c => c.name === n)!.id]
    expect(overlaps(m, places)).toBe(0)
    // No table of another kind stands inside the area of one.
    for (const k of kinds) {
      const own = m.cards.filter(c => c.name.startsWith(k)).map(c => places[c.id]), x = own.map(p => p[0]), y = own.map(p => p[1])
      const inside = m.cards.filter(c => { const p = places[c.id]; return !c.name.startsWith(k) && p[0] >= Math.min(...x) && p[0] <= Math.max(...x) && p[1] >= Math.min(...y) && p[1] <= Math.max(...y) })
      expect(inside.map(c => c.name), k).toEqual([])
    }
    const right = Math.max(...m.cards.map(c => places[c.id][0])), low = Math.max(...m.cards.map(c => places[c.id][1]))
    expect(at('user')[0]).toBeGreaterThan(right * 0.2); expect(at('user')[0]).toBeLessThan(right * 0.8)
    expect(at('user')[1]).toBeGreaterThan(low * 0.15); expect(at('user')[1]).toBeLessThan(low * 0.85)
  })
  it('lays everything out again when most tables were just brought in, and only then', () => {
    const m = modelOf([table('users'), ...Array.from({ length: 30 }, (_, i) => table(`t_${i}`, ['users']))], 'all'), all = quick(m)
    expect(crowded(m, { [m.cards[0].id]: [0, 0] })).toBe(true)
    expect(crowded(m, Object.fromEntries(Object.entries(all).slice(0, 25)))).toBe(false)
    expect(crowded(m, all)).toBe(false)
  })
})
