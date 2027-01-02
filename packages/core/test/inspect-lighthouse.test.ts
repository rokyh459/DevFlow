import { expect, test } from 'vitest'
import { foundText } from '@devflow/core/inspect/found'
import { addRun, runOf, since, type Run, type Runs } from '@devflow/core/inspect/lighthouse/history'
import { lighthouseReport } from '@devflow/core/inspect/lighthouse/report'
import { metricsOf, othersOf, problemsOf, sentTo, toneOf } from '@devflow/core/inspect/lighthouse/results'
import { resultOf, stateOf, type LighthouseResult } from '@devflow/core/inspect/lighthouse/schema'
import { pagesIn, readSitemap } from '@devflow/core/inspect/lighthouse/sitemap'
import { shorten } from '../../devflow-chrome-mcp/src/local/lighthouseShort.js'
import { lhr } from '../../devflow-chrome-mcp/test/fakes/lighthouse.js'

/** A real result, as the helper gives it. */
const real = (more: Partial<LighthouseResult> = {}) => resultOf({ result: { id: 'one-run', url: 'http://127.0.0.1:4877/', device: 'phone', times: 1, ...shorten(lhr()), ...more } })!

test('what is wrong comes the worst first, with what it saves and where it is', () => {
  const all = problemsOf(real())
  expect(all[0]).toMatchObject({ id: 'render-blocking-insight', weight: 3, saves: 'Saves 1.8 s', more: expect.stringContaining('render-blocking') })
  expect(all[0].places[0].note).toMatch(/^604 ms: http.*slow\.js$/)
  expect(all.map(p => p.weight)).toEqual(all.map(p => p.weight).sort((a, b) => b - a))
  const picture = all.find(p => p.id === 'image-alt')!
  expect(picture).toMatchObject({ title: 'Image elements do not have [alt] attributes', weight: 3, places: [{ at: ['body > img'], html: '<img src="/hat.png">' }] })
  for (const p of all) expect(p.fix).not.toMatch(/\]\(|\[Learn/)
  expect(problemsOf(real(), 'seo').every(p => p.categories.includes('seo'))).toBe(true)
  expect(othersOf(real(), 'manual', 'accessibility').length).toBeGreaterThan(5)
})
test('the numbers have a name, a unit and Lighthouse’s colours', () => {
  expect(metricsOf(real()).map(m => `${m.label} ${m.value} ${m.tone}`)).toEqual([
    'First paint 2.5 s amber', 'Largest paint 2.5 s amber', 'Blocked 175 ms green', 'Layout jumps 0 green', 'Speed index 2.5 s green',
  ])
  expect([90, 89, 50, 49, null].map(toneOf)).toEqual(['green', 'amber', 'amber', 'red', undefined])
})
test('it says when another page was looked at', () => {
  const to = (url: string, final: string) => sentTo({ url, final })
  expect(to('https://a.test/cart', 'https://a.test/login?next=cart')).toBe('/login')
  expect(to('https://a.test/', 'https://b.test/in')).toBe('b.test/in')
  expect(to('http://a.test/cart?x=1', 'https://a.test/cart/#top')).toBeNull()
})
test('the texts for a task and a doc hold no secret of the address', () => {
  const r = real({ url: 'http://127.0.0.1:4877/?token=s3cret', final: 'http://127.0.0.1:4877/login?token=s3cret' }), text = lighthouseReport(r, 'today')
  expect(text).toContain('| Accessibility | 38 |'); expect(text).toContain('It was sent to `/login`'); expect(text).toContain('### To test by hand')
  expect(text.match(/### Render-blocking requests/g)).toHaveLength(1)
  expect(foundText(problemsOf(r).slice(0, 2), r.url)).toContain('- [ ] Render-blocking requests')
  expect(text + foundText(problemsOf(r), r.url)).not.toContain('s3cret')
})
test('an answer of another kind is refused', () => {
  expect(() => stateOf({ installed: 'yes' })).toThrow(/can’t read/)
  expect(() => resultOf({ result: { ...real(), url: 'javascript:alert(1)' } })).toThrow(/can’t read/)
  expect(() => resultOf({ result: { ...real(), film: [{ ms: 1, data: 'https://spy.test/x.png' }] } })).toThrow(/can’t read/)
  expect(resultOf({ result: null })).toBeNull()
})

test('the runs of a page are kept without what is on it, and only so many', () => {
  const run = runOf(real())
  expect(run.failed).toContain('image-alt'); expect(JSON.stringify(run)).not.toMatch(/hat\.png|127\.0/)
  const nth = (n: number): Run => ({ ...run, id: `r${n}`, at: new Date(2026, 0, 1, 0, n).toISOString() })
  let all: Runs = {}
  for (let n = 0; n < 35; n++) all = addRun(all, 'phone a', nth(n))
  all = addRun(all, 'phone a', nth(34))
  expect(all['phone a']).toHaveLength(30); expect(all['phone a'][0].id).toBe('r34')
  for (let n = 0; n < 101; n++) all = addRun(all, `phone ${n}`, nth(50 + n))
  expect(Object.keys(all)).toHaveLength(100); expect(all['phone a']).toBeUndefined()
})
test('a run says what was fixed and what is new since the one before', () => {
  const before = runOf(real()), after: Run = { ...before, scores: { ...before.scores, performance: 95, seo: null }, failed: [...before.failed.filter(id => id !== 'image-alt'), 'is-on-https'] }
  expect(since(after, before)).toMatchObject({ scores: { performance: 4, accessibility: 0, seo: 0 }, fixed: ['image-alt'], fresh: ['is-on-https'] })
})

test('the pages come from a sitemap of the same site, or from what was typed', () => {
  const xml = `<urlset><url><loc> https://a.test/one?x=1&amp;y=2 </loc></url><url><loc><![CDATA[https://a.test/two]]></loc></url><url><loc>https://a.test/two#top</loc></url>
    <url><loc>https://b.test/other</loc></url><url><loc>javascript:alert(1)</loc></url></urlset>`
  expect(readSitemap(xml, 'https://a.test/')).toEqual({ maps: false, urls: ['https://a.test/one?x=1&y=2', 'https://a.test/two'] })
  expect(readSitemap('<sitemapindex><sitemap><loc>https://a.test/s1.xml</loc></sitemap></sitemapindex>', 'https://a.test/').maps).toBe(true)
  expect(readSitemap('<html>Not found', 'https://a.test/').urls).toEqual([])
  expect(pagesIn('/cart, b.test/x\nhttp://localhost:3000/  /cart file:///etc hello', 'https://a.test/in?x')).toEqual({
    urls: ['https://a.test/cart', 'https://b.test/x', 'http://localhost:3000/'], wrong: ['file:///etc', 'hello'],
  })
})
