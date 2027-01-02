/** Which pages to look at: from what a person pasted, or from the site's own list. */
export const MOST_PAGES = 50

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
/** The background has no DOMParser, and of a sitemap only its addresses matter. `maps`: it is a list of other sitemaps. */
export function readSitemap(xml: string, page: string): { maps: boolean; urls: string[] } {
  const { host } = new URL(page), urls = new Set<string>()
  for (const [, raw] of xml.matchAll(/<(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)) {
    const url = raw.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITY[name])
    // Only of the same site: a sitemap may name others.
    if (URL.canParse(url) && /^https?:/.test(url) && new URL(url).host === host) urls.add(url.split('#')[0])
  }
  return { maps: /<(?:\w+:)?sitemapindex[\s>]/.test(xml), urls: [...urls] }
}

/** Addresses as they were typed, one after another. A path alone is one of the site in the tab. `wrong`: what isn't an address. */
export function pagesIn(text: string, page: string): { urls: string[]; wrong: string[] } {
  const urls = new Set<string>(), wrong: string[] = []
  for (const one of text.split(/[\s,]+/).filter(Boolean)) {
    const full = one.startsWith('/') ? new URL(one, page).href : /^https?:\/\//i.test(one) ? one : `https://${one}`
    if (URL.canParse(full) && (one.startsWith('/') || /[.:]/.test(new URL(full).host) || new URL(full).hostname === 'localhost')) urls.add(new URL(full).href.split('#')[0])
    else wrong.push(one)
  }
  return { urls: [...urls], wrong }
}
