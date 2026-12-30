import type { Found, Place, Weight } from './found'
import { mayRead, readRobots } from './robots'

/** What the script in the page reads (modules/inspect/ui/page.ts). */
export interface PageFacts {
  url: string; title: string; description: string | null; robots: string; viewport: string | null
  canonical: string[]; headings: { level: number; text: string; at: string }[]
  share: { title: boolean; description: boolean; image: boolean }
  languages: { code: string; href: string }[]
  /** What is wrong with each block of structured data that can't be read. */
  badData: string[]
}
/** What the site answered. null: it couldn't be asked, so nothing is said about it. */
export interface SiteFacts { robots: { status: number; text: string } | null; sitemap: number | null; /** The X-Robots-Tag of the page. */ header: string | null }

const TITLE = 60, ABOUT = 160
const same = (a: string, b: string) => { const plain = (u: string) => { const x = new URL(u); return `${x.host}${x.pathname.replace(/\/$/, '')}${x.search}` }; return plain(a) === plain(b) }
const isUrl = (u: string) => /^https?:\/\//i.test(u) && URL.canParse(u)
const hides = (rules: string) => /\b(noindex|none)\b/i.test(rules)

export function checkSeo(p: PageFacts, site: SiteFacts): Found[] {
  const out: Found[] = []
  const say = (id: string, weight: Weight, title: string, fix: string, places: Place[] = []) => out.push({ id: `seo.${id}`, area: 'seo', weight, title, fix, places })
  const path = (() => { const u = new URL(p.url); return u.pathname + u.search })()

  if (hides(p.robots)) say('noindex', 3, 'Google is told to leave this page out', 'Take `noindex` out of `<meta name="robots">`, unless that is what you want.')
  else if (hides(site.header ?? '')) say('noindex', 3, 'Google is told to leave this page out', 'Take `noindex` out of the `X-Robots-Tag` header, unless that is what you want.')
  if (site.robots?.status === 200 && !mayRead(site.robots.text, path))
    say('blocked', 3, 'robots.txt keeps Google out', 'Take the `Disallow` rule for this page out of robots.txt, unless that is what you want.')
  if (!p.title.trim()) say('title', 3, 'The page has no title for Google', 'Add a `<title>` that says what the page is, in up to 60 characters.')
  else if (p.title.trim().length > TITLE) say('title-long', 1, 'The title is cut off in Google', `It has ${p.title.trim().length} characters. Keep it to about ${TITLE}, the important words first.`)
  if (!p.description?.trim()) say('description', 2, 'The page has no description', `Add \`<meta name="description">\` with one or two sentences, up to ${ABOUT} characters.`)
  else if (p.description.trim().length > ABOUT) say('description-long', 1, 'The description is cut off in Google', `It has ${p.description.trim().length} characters. Keep it to about ${ABOUT}.`)
  if (!p.viewport?.trim()) say('viewport', 3, 'The page isn’t made for phones', 'Add `<meta name="viewport" content="width=device-width, initial-scale=1">`.')

  const tops = p.headings.filter(h => h.level === 1)
  if (!tops.length) say('h1', 2, 'There is no main heading', 'Add one `<h1>` that says what the page is about.')
  else if (tops.length > 1) say('h1-many', 1, 'There is more than one main heading', 'Keep one `<h1>` and make the others `<h2>`.', tops.map(h => ({ at: [h.at], note: h.text })))
  const jumps = p.headings.filter((h, i) => i > 0 && h.level > p.headings[i - 1].level + 1)
  if (jumps.length)
    say('headings', 1, 'Headings skip a level', 'After an `<h2>` comes an `<h3>`, not an `<h4>`. Set the size with CSS.', jumps.map(h => ({ at: [h.at], note: `h${h.level}: ${h.text}` })))

  if (!p.canonical.length) say('canonical', 1, 'The page doesn’t say its own address', 'Add `<link rel="canonical">` with the full address, so copies with other parameters count as this page.')
  else if (new Set(p.canonical).size > 1) say('canonical-many', 2, 'The page gives more than one address of its own', 'Keep one `<link rel="canonical">`. Google ignores them when they disagree.')
  else if (!isUrl(p.canonical[0])) say('canonical-bad', 2, 'The page’s own address can’t be read', 'Write the full address in `<link rel="canonical">`, with https://.')
  else if (!same(p.canonical[0], p.url))
    say('canonical-other', 2, 'Google is sent to another page', `\`<link rel="canonical">\` names ${p.canonical[0].slice(0, 200)}. Correct it, unless this page is a copy of that one.`)

  const lacks = [!p.share.title && '`og:title`', !p.share.description && '`og:description`', !p.share.image && '`og:image`'].filter(Boolean)
  if (lacks.length) say('share', 1, 'A shared link looks bare', `Chats and social sites show a picture and a text. Add ${lacks.join(', ')}.`)
  const codes = p.languages.filter(l => !/^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i.test(l.code) || !isUrl(l.href))
  const wrong = 'Each `hreflang` needs a code such as `en` or `en-GB`, and a full address.'
  if (codes.length) say('languages', 2, 'Links to other languages are wrong', wrong, codes.map(l => ({ at: [], note: `${l.code || 'no code'}: ${l.href}` })))
  if (p.languages.length && !p.languages.some(l => isUrl(l.href) && same(l.href, p.url)))
    say('languages-self', 1, 'The languages leave this page out', 'The list of `hreflang` links names every version, also the one it is on.')
  if (p.badData.length) say('data', 2, 'Structured data can’t be read', 'Correct the JSON in `<script type="application/ld+json">`.', p.badData.map(note => ({ at: [], note })))

  if (site.robots && site.robots.status === 404) say('robots', 1, 'The site has no robots.txt', 'Add one with a line that names the sitemap.')
  const named = site.robots?.status === 200 && readRobots(site.robots.text).sitemaps.length > 0
  if (site.sitemap === 404 && !named) say('sitemap', 1, 'The site has no sitemap', 'Add /sitemap.xml with your pages, and name it in robots.txt.')
  return out
}
