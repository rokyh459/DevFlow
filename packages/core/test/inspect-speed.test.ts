import { expect, test } from 'vitest'
import { compare, LINKS } from '@devflow/core/inspect/found'
import { brokenLinks, linksToTry } from '@devflow/core/inspect/links'
import { checkSafety, type SafetyFacts } from '@devflow/core/inspect/safety'
import { checkSpeed, jumpScore, measures, type SpeedFacts } from '@devflow/core/inspect/speed'

const FAST: SpeedFacts = { paint: { first: 400, largest: 900, largestAt: 'h1' }, jumps: [], server: 90, files: [], pictures: [], dense: 1 }
const jump = (value: number, at: number, places: string[] = []) => ({ value, at, places })
const file = (url: string, more: Partial<SpeedFacts['files'][number]> = {}) => ({ url: `https://a.test/${url}`, kind: 'script', ms: 100, size: 1000, blocks: false, ...more })
const ids = (p: Partial<SpeedFacts>) => checkSpeed({ ...FAST, ...p }).map(f => `${f.id.slice(6)} ${f.weight}`)

test('a fast page has nothing to say, and its numbers are still told', () => {
  expect(ids({})).toEqual([])
  expect(measures(FAST)?.map(m => [m.label, m.value, m.weight])).toEqual([['First paint', '400 ms', null], ['Largest paint', '900 ms', null], ['Layout jumps', '0', null]])
  expect(measures({ ...FAST, paint: null })).toBeNull()
})
test('what is slow is weighed by Google’s limits, and says what it waits for', () => {
  const files = [file('a.js?token=s3cret', { blocks: true, ms: 1500 }), file('b.js', { ms: 1200 })]
  expect(ids({ paint: { first: 2000, largest: 4100, largestAt: null }, server: 900, files })).toEqual(['server 2', 'first 2', 'largest 3', 'files 1'])
  const [first] = checkSpeed({ ...FAST, paint: { first: 2000, largest: null, largestAt: null }, files })
  expect(first.places).toHaveLength(1)
  expect(first.places[0].note).not.toContain('s3cret')
  // The tab wasn't in view: nothing is said about what was painted.
  expect(ids({ paint: null, jumps: [jump(1, 0)] })).toEqual([])
})
test('jumps count in bursts', () => {
  expect(jumpScore([jump(0.06, 100), jump(0.06, 900), jump(0.1, 5000)])).toBe(0.12)
  expect(jumpScore([0, 900, 1800, 2700, 3600, 4500, 5400].map(at => jump(0.1, at)))).toBe(0.6)
  expect(ids({ jumps: [jump(0.06, 1), jump(0.05, 2)] })).toEqual(['jumps 2'])
})
test('only pictures that waste something are named', () => {
  const picture = (name: string, size: number | null) => file(name, { kind: 'picture', size })
  const own = (name: string, width: number) => ({ url: `https://a.test/${name}`, at: `#${name[0]}`, shown: 100, own: width })
  const files = [picture('h.png', 2_400_000), picture('w.png', 90_000), picture('s.png', 9000), picture('n.png', null)]
  const pictures = [own('h.png', 200), own('w.png', 1000), own('s.png', 1000), own('n.png', 1000)]
  const found = checkSpeed({ ...FAST, files, pictures })
  expect(found.map(f => [f.id, f.places.map(p => `${p.at} ${p.note}`)])).toEqual([
    ['speed.heavy', ['#h 2.4 MB: https://a.test/h.png']], ['speed.wide', ['#w 1000 px wide, shown at 100: https://a.test/w.png']],
  ])
})

const SAFE: SafetyFacts = { url: 'https://a.test/', secure: true, plain: [], cookies: [], policy: false }
const sent = (h: Record<string, string>) => new Headers(h)
const GOOD = { 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=1', 'content-security-policy': "frame-ancestors 'self'" }
test('safety: encryption, headers and cookies, by name only', () => {
  expect(checkSafety(SAFE, sent(GOOD))).toEqual([])
  expect(checkSafety(SAFE, null)).toEqual([]) // it didn't answer: nothing is claimed
  expect(checkSafety(SAFE, sent({}))[0].places).toHaveLength(4)
  expect(checkSafety({ ...SAFE, url: 'http://localhost/', policy: true }, sent({}))[0].places).toHaveLength(2)
  expect(checkSafety({ ...SAFE, url: 'http://a.test/', secure: false }, null).map(f => f.id)).toEqual(['safety.http'])
  expect(checkSafety({ ...SAFE, plain: [{ url: 'http://b.test/x.js', at: 'script' }] }, null).map(f => f.id)).toEqual(['safety.plain'])
  const cookies = ['PHPSESSID', 'connect.sid', 'auth_token', 'access_token', 'session', 'XSRF-TOKEN', 'csrf_token', 'theme', 'side', 'author', 'sidebar']
  expect(checkSafety({ ...SAFE, cookies }, null)[0].places.map(p => p.note)).toEqual(cookies.slice(0, 5))
})

test('only links that do nothing are tried, and signing in isn’t broken', () => {
  const link = (url: string) => ({ url, at: 'a' })
  const urls = ['https://a.test/1#x', 'https://a.test/1', 'https://a.test/#top', 'https://b.test/', 'mailto:a@b.c', 'https://a.test/logout', 'https://a.test/r?token=abc', 'https://a.test/2?p=1']
  expect(linksToTry(urls.map(link), 'https://a.test/').map(l => l.url)).toEqual(['https://a.test/1', 'https://a.test/2?p=1'])
  const tried = [200, 0, null, 401, 403, 405, 501, 404, 500].map(status => ({ ...link(`https://a.test/${status}`), status }))
  expect(brokenLinks(tried)?.places.map(p => p.note)).toEqual(['404: /404', '500: /500'])
  expect(brokenLinks(tried.slice(0, 4))).toBeNull()
  // Not looked at this time isn't fixed.
  expect(compare({ [LINKS]: 2 }, {})).toEqual({ fixed: 0, left: 0, fresh: 0 })
  expect(compare({ [LINKS]: 2 }, { [LINKS]: 0 })).toEqual({ fixed: 2, left: 0, fresh: 0 })
})
