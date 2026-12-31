import { expect, test } from 'vitest'
import { contrast, fromAxe, readable, type AxeRule } from '@devflow/core/inspect/access'
import { checkReport, compare, countsOf, foundText, worstFirst, type Found } from '@devflow/core/inspect/found'
import { mayRead, readRobots } from '@devflow/core/inspect/robots'
import { checkSeo, type PageFacts, type SiteFacts } from '@devflow/core/inspect/seo'

const GOOD: PageFacts = {
  url: 'https://shop.test/orders?page=2', title: 'Orders', description: 'All your orders.', robots: '', viewport: 'width=device-width', canonical: ['https://shop.test/orders?page=2'],
  headings: [{ level: 1, text: 'Orders', at: 'h1' }, { level: 2, text: 'Open', at: 'h2' }], share: { title: true, description: true, image: true }, languages: [], badData: [],
}
const SITE: SiteFacts = { robots: { status: 200, text: 'Sitemap: https://shop.test/map.xml' }, sitemap: 404, header: null }
const ids = (p: Partial<PageFacts> = {}, s: Partial<SiteFacts> = {}) => checkSeo({ ...GOOD, ...p }, { ...SITE, ...s }).map(f => f.id.slice(4))

test('a good page has nothing wrong for search engines', () => expect(ids()).toEqual([]))
test('each thing that is wrong for search engines is said once', () => {
  expect(ids({ robots: 'NOINDEX, follow' }, { header: 'noindex' })).toEqual(['noindex'])
  expect(ids({}, { header: 'googlebot: noindex' })).toEqual(['noindex'])
  expect(ids({}, { robots: { status: 200, text: 'User-agent: *\nDisallow: /orders\nSitemap: https://shop.test/map.xml' } })).toEqual(['blocked'])
  expect(ids({ title: ' ', description: null, viewport: null })).toEqual(['title', 'description', 'viewport'])
  expect(ids({ title: 'x'.repeat(61), description: 'x'.repeat(161) })).toEqual(['title-long', 'description-long'])
  expect(ids({ headings: [{ level: 2, text: 'a', at: 'x' }, { level: 4, text: 'b', at: 'y' }] })).toEqual(['h1', 'headings'])
  expect(ids({ headings: [GOOD.headings[0], GOOD.headings[0]] })).toEqual(['h1-many'])
  expect([ids({ canonical: [] }), ids({ canonical: ['/orders'] }), ids({ canonical: ['https://shop.test/'] }), ids({ canonical: ['https://shop.test/a', 'https://shop.test/b'] })])
    .toEqual([['canonical'], ['canonical-bad'], ['canonical-other'], ['canonical-many']])
  expect(ids({ share: { title: true, description: false, image: false } })).toEqual(['share'])
  expect(ids({ languages: [{ code: 'english', href: 'https://shop.test/en' }, { code: 'fr', href: 'https://shop.test/fr' }] })).toEqual(['languages', 'languages-self'])
  expect(ids({ badData: ['Unexpected token'] })).toEqual(['data'])
  expect([ids({}, { robots: { status: 404, text: '' } }), ids({}, { robots: null, sitemap: null })]).toEqual([['robots', 'sitemap'], []])
})

test('robots.txt is read as Google reads it', () => {
  const text = 'User-agent: *\nDisallow: /private # not this\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: Bingbot\nUser-agent: Other\nDisallow: /\nSitemap: https://a.test/s.xml'
  expect(['/', '/private/x', '/private/open/1', '/a/b.pdf', '/a/b.pdf?x', '/a.pdf.html'].map(p => mayRead(text, p))).toEqual([true, false, true, false, true, true])
  expect(readRobots(text).sitemaps).toEqual(['https://a.test/s.xml'])
  const forGoogle = `User-agent: Googlebot\nDisallow: /g\n${text}`
  expect([mayRead('', '/x'), mayRead('User-agent: *\nDisallow:', '/x'), mayRead(forGoogle, '/private/x'), mayRead('<html>not found', '/x')]).toEqual([true, true, true, true])
})

const axe = (id: string, more: Partial<AxeRule> = {}): AxeRule => ({
  id, impact: 'serious', help: 'As axe says it', helpUrl: 'https://dequeuniversity.com/rules/axe/4/x?application=axeAPI',
  nodes: [{ target: ['#a'], html: '<p>', any: [] }], ...more,
})
test('accessibility problems come in plain words, with a colour that can be read', () => {
  const data = { fgColor: '#999999', bgColor: '#ffffff', contrastRatio: 2.84, expectedContrastRatio: '4.5:1' }
  const nodes = [{ target: [['#host', 'p']], html: '<p>', any: [{ id: 'color-contrast', data }] }]
  const [low, odd] = fromAxe([axe('color-contrast', { nodes }), axe('some-new-rule', { impact: 'minor' }), axe('label', { nodes: [] })])
  expect(low).toMatchObject({ id: 'access.color-contrast', weight: 2, title: 'Text is too light to read', more: 'https://dequeuniversity.com/rules/axe/4/x' })
  expect(low.places[0].at).toEqual(['#host', 'p'])
  expect(low.places[0].note).toMatch(/^Contrast is 2.84, it needs 4.5. Use #[\da-f]{6} instead of #999999.$/)
  expect(odd).toMatchObject({ title: 'As axe says it', weight: 1 })
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21)
  const fixed = readable('#777777', '#222222', 4.5)!, value = parseInt(fixed.slice(1, 3), 16)
  expect(value).toBeGreaterThan(0x77)
  expect(contrast([value, value, value], [0x22, 0x22, 0x22])).toBeGreaterThanOrEqual(4.5)
  expect(readable('red', '#fff', 4.5)).toBeNull()
})

const found = (id: string, more: Partial<Found> = {}): Found => ({ id, area: 'seo', weight: 1, title: id, fix: `Fix ${id}.`, places: [], ...more })
const two = [{ at: ['#a'], note: 'one' }, { at: ['#b`c'] }]
test('the worst comes first, and two checks are compared', () => {
  expect(worstFirst([found('a'), found('b', { weight: 3 }), found('c', { places: two })]).map(f => f.id)).toEqual(['b', 'c', 'a'])
  expect(compare(countsOf([found('a'), found('c', { places: two })]), { c: 1, d: 3 })).toEqual({ fixed: 2, left: 1, fresh: 3 })
  expect(compare({}, {})).toEqual({ fixed: 0, left: 0, fresh: 0 })
})
test('a task explains each, and a report never says that a page complies', () => {
  const list = [found('a', { places: two }), found('b', { more: 'https://why.test/' })], text = foundText(list, 'https://shop.test/?token=x')
  expect(text).toContain('- [ ] a (2 places)\n- [ ] b')
  expect(text).toContain('### a\n\nFix a.\n\n- `#a`: one\n- `#b c`')
  expect(text).not.toContain('token=x')
  expect(foundText([list[1]], 'https://shop.test/')).toBe('Page: <https://shop.test/>\n\nFix b.\n\nMore: <https://why.test/>')
  const report = checkReport(list, { page: 'https://shop.test/', on: 'today', byHand: ['zoom'] })
  expect(report).toContain('| SEO | 0 | 0 | 2 |')
  expect(report).toContain('## Accessibility\n\nChecked against WCAG 2.1 AA')
  expect(report).toContain('Nothing found automatically.')
  expect(report).toContain('- [x] Zoom to 200%')
  expect(report).toContain('- [ ] Use it with only the keyboard')
})
