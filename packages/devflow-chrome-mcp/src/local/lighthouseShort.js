/**
 * Of a whole Lighthouse result (a quarter of a megabyte and more), what DevFlow shows: the scores, the numbers, a few small
 * pictures of the page as it loaded, and each check with where it failed.
 */
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
const PLACES = 20, FRAMES = 8
const cut = (text, most = 300) => (typeof text === 'string' && text ? text.slice(0, most) : null)
const number = n => (typeof n === 'number' && Number.isFinite(n) ? n : null)

/** One row of a check's table: the element, the file, and what it costs. */
function placeOf(item) {
  const values = Object.values(item).filter(v => v && typeof v === 'object'), node = values.find(v => v.type === 'node'), source = values.find(v => v.type === 'source-location')
  const link = values.find(v => v.type === 'link'), named = typeof item.source === 'string' && /^https?:/.test(item.source) ? item.source : null
  const url = item.url ?? item.href ?? source?.url ?? link?.url ?? named
  // “Fix any of the following” lists every way out; the first says what is wrong. “All” means each of them is.
  const said = node?.explanation?.split('\n').map(l => l.trim()).filter(Boolean) ?? [], why = (/\bany of\b/.test(said[0]) ? said.slice(1, 2) : said.slice(1)).join('. ')
  return {
    at: cut(node?.selector, 500), html: cut(node?.snippet), url: cut(typeof url === 'string' ? url : url?.value, 1000), line: number(source?.line) === null ? null : source.line + 1,
    ms: number(item.wastedMs), bytes: number(item.wastedBytes), text: cut(why || (typeof item.description === 'string' ? item.description : null) || (typeof item.text === 'string' ? item.text : null)),
  }
}
/** A check can have several tables, or lists of them. */
function rowsOf(details) {
  if (!details) return []
  if (details.type === 'table' || details.type === 'opportunity') return details.items ?? []
  if (details.type === 'list') return (details.items ?? []).flatMap(rowsOf)
  if (details.type === 'list-section') return rowsOf(details.value)
  return details.type === 'node' ? [{ node: details }] : []
}
const says = p => p.at || p.html || p.url || p.text

export function shorten(lhr) {
  const checks = new Map(), metrics = []
  for (const category of CATEGORIES) for (const ref of lhr.categories[category]?.auditRefs ?? []) {
    const a = lhr.audits[ref.id]
    if (!a || ref.group === 'hidden' || ['notApplicable', 'informative', 'error'].includes(a.scoreDisplayMode)) continue
    if (ref.group === 'metrics') { metrics.push({ id: a.id, value: number(a.numericValue), score: number(a.score) }); continue }
    if (checks.has(a.id)) { checks.get(a.id).categories.push(category); continue }
    const state = a.scoreDisplayMode === 'manual' ? 'manual' : a.score === null || a.score >= 0.9 ? 'passed' : 'failed'
    const places = state === 'failed' ? rowsOf(a.details).map(placeOf).filter(says) : []
    const { CLS, ...times } = a.metricSavings ?? {}, saved = Object.values(times).filter(n => number(n) !== null && n >= 1)
    checks.set(a.id, {
      id: a.id, categories: [category], state, title: cut(a.title) ?? a.id, about: cut(a.description, 1000) ?? '', value: state === 'failed' ? cut(a.displayValue) : null,
      weight: number(ref.weight) ?? 0, ms: saved.length ? Math.round(Math.max(...saved)) : null, shift: number(CLS), places: places.slice(0, PLACES), more: Math.max(0, places.length - PLACES),
    })
  }
  return {
    at: lhr.fetchTime, final: lhr.finalDisplayedUrl, version: lhr.lighthouseVersion,
    scores: Object.fromEntries(CATEGORIES.map(c => [c, number(lhr.categories[c]?.score) === null ? null : Math.round(lhr.categories[c].score * 100)])),
    metrics, checks: [...checks.values()],
    film: (lhr.audits['screenshot-thumbnails']?.details?.items ?? []).slice(0, FRAMES).filter(f => typeof f.data === 'string' && f.data.length < 60_000).map(f => ({ ms: Math.round(f.timing), data: f.data })),
  }
}
