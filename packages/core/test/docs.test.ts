import { embeddedFiles, listedDocs } from '@devflow/core/docs/embedded'
import { describe, expect, it } from 'vitest'
import { docProblems } from '@devflow/core/docs/validate'
import { starter, TEMPLATES, type Template } from '@devflow/core/docs/templates'
import { EXAMPLES } from '@devflow/core/docs/examples'
import { renderDocMarkdown, readerHtml } from '@devflow/core/docs/markdown'
import { keptIn } from '@devflow/core/model/store'
import { execute, project } from '../../../tests/support/helpers'

const md = (source: string) => renderDocMarkdown(source).html

describe('doc format', () => {
  it('every starter is valid', () => {
    for (const t of Object.keys(TEMPLATES) as Template[]) expect(docProblems({ format: 'md', template: t, body: starter(t) }), t).toEqual([])
    expect(starter('plan')).toContain('::roadmap')
  })
  it('the example of every template is a doc of that kind', () => {
    for (const [t, e] of Object.entries(EXAMPLES)) expect(docProblems({ format: 'md', template: t as Template, body: e.body }), t).toEqual([])
  })
  it('wants a template’s sections, in order', async () => {
    const body = starter('decision')
    expect(docProblems({ format: 'md', template: 'decision', body: body.replace('## Options', '## Choices') })[0]).toMatch(/needs these sections: Options/)
    expect(docProblems({ format: 'md', template: 'decision', body: '## Options\n## Context\n## Decision\n## Consequences' })[0]).toMatch(/in this order/)
    expect(docProblems({ format: 'md', template: 'decision', body: '```\n## Context\n```' })[0]).toMatch(/Context/)
    const p = await project()
    await expect(execute('doc.create', { projectId: p.id, title: 'x', template: 'decision', format: 'md', body: 'hi' })).rejects.toThrow(/DevFlow’s format/)
  })
  it('has no “Designed” format any more', async () => {
    const p = await project()
    await expect(execute('doc.create', { projectId: p.id, title: 'x', format: 'html', body: '<df-hero title="x"></df-hero>' })).rejects.toThrow()
  })
})

describe('doc Markdown', () => {
  it('turns GitHub alerts into callouts', () => {
    expect(md('> [!NOTE]\n> Read this.')).toMatch(/<div class="callout callout-info" role="note"><p>Read this.<\/p>\s*<\/div>/)
    expect(md('> [!TIP]\n> a')).toContain('callout-success')
    expect(md('> [!WARNING]\n> a')).toContain('callout-warning')
    expect(md('> [!CAUTION]\n> a')).toContain('callout-danger')
    expect(md('> just a quote')).toContain('<blockquote>')
  })
  it('draws steps, tabs, accordions and cards', () => {
    expect(md(':::steps\n### One\na\n### Two\nb\n:::')).toMatch(/<div class="steps"><h3 id="one">One<\/h3>[\s\S]*<h3 id="two">/)
    const tabs = md('::::tabs\n:::tab{title="npm"}\n`npm i`\n:::\n:::tab{title="pnpm"}\n`pnpm add`\n:::\n::::')
    expect(tabs).toMatch(/^<div class="tabs"><div class="tabs-panel"><p class="tabs-title">npm<\/p>/)
    expect(tabs.match(/tabs-panel/g)).toHaveLength(2)
    expect(md(':::accordion{title="More"}\nhidden\n:::')).toMatch(/<details class="accordion"><summary class="accordion-summary">More<\/summary><p>hidden<\/p>\s*<\/details>/)
    const cards = md('::::cards\n:::card{title="Guide" href="https://x.dev"}\nRead it\n:::\n:::card{title="Plain"}\nno link\n:::\n::::')
    expect(cards).toContain('<a class="card" href="https://x.dev"><span class="card-title">Guide</span><span class="card-desc">Read it</span></a>')
    expect(cards).toContain('<div class="card"><span class="card-title">Plain</span>')
  })
  it('shows an unknown block as typed, and an unclosed one as text', () => {
    expect(md(':::nope\nx\n:::')).toContain(':::nope')
    expect(md(':::steps\nnever closed')).toContain(':::steps')
  })
  it('titles code, draws mermaid, and builds the contents', () => {
    expect(md('```ts title="src/a.ts"\nconst a = 1 < 2\n```')).toBe('<figure class="code-block"><figcaption class="code-title">src/a.ts</figcaption><pre><code class="language-ts">const a = 1 &lt; 2</code></pre></figure>')
    expect(md('```mermaid\nflowchart LR\nA --> B\n```')).toMatch(/^<figure class="diagram"><svg/)
    const { toc } = renderDocMarkdown('## One\n### Sub\n## One\n#### deep')
    expect(toc).toEqual([{ id: 'one', text: 'One', depth: 2 }, { id: 'sub', text: 'Sub', depth: 3 }, { id: 'one-1', text: 'One', depth: 2 }])
  })
  it('leaves live blocks empty without a project, and shows raw HTML as text', () => {
    expect(md('::roadmap')).toBe('<div class="live"></div>')
    expect(md('<b>hi</b>')).toContain('&lt;b&gt;')
  })
  it('puts the reader together', () => {
    const page = readerHtml({ title: 'T <x>', description: 'D', body: '<p>b</p>', toc: [{ id: 'a', text: 'A', depth: 2 }, { id: 'b', text: 'B', depth: 3 }], pager: { next: { title: 'N', href: '#/n' } } })
    expect(page).toContain('<h1 class="reader-title">T &lt;x&gt;</h1>')
    expect(page).toContain('class="reader has-toc"')
    expect(page).toContain('<li data-depth="1"><a href="#b">B</a></li>')
    expect(page).toContain('<a class="next" href="#/n">')
    expect(readerHtml({ title: 'T', body: '', toc: [{ id: 'a', text: 'A', depth: 2 }] })).not.toContain('has-toc')
    const nav = { title: 'Relay', heading: 'Docs', items: [{ title: 'One', href: '#/1', current: true }, { title: 'Two', href: '#/2', icon: 'page' as const }] }
    const withNav = readerHtml({ title: 'T', body: '', nav, meta: 'Ana · now' })
    expect(withNav).toContain('class="reader has-nav"')
    expect(withNav).toMatch(/<a href="#\/1" aria-current="page"><svg[^]*?<\/svg><span>One<\/span><\/a>/)
    expect(withNav).toContain('class="reader-pop pop-nav"')
    expect(readerHtml({ title: 'T', body: '', nav: { ...nav, items: nav.items.slice(0, 1) } })).not.toContain('has-nav')
  })
})

describe('web-page docs', () => {
  it('take any HTML, CSS and JavaScript, and back up as an .html file', async () => {
    const { pathFor, serializeRecord, deserializeRecord } = await import('@devflow/core/sync/files')
    const { pageStarter } = await import('@devflow/core/docs/templates')
    const body = '<!DOCTYPE html><style>h1{color:red}</style><h1 onclick="x()">Hi</h1><script>alert(1)</script>'
    expect(docProblems({ format: 'page', template: 'blank', body })).toEqual([])
    expect(docProblems({ format: 'page', template: 'blank', body: pageStarter('A "quoted" <title>') })).toEqual([])
    const doc = { id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', projectId: null, title: 'Page', template: 'blank', format: 'page', order: 0, file: null, body } as any
    expect(pathFor('doc', doc)).toMatch(/\.html$/)
    const back = deserializeRecord(serializeRecord('doc', doc), 'html')
    expect(back.body).toBe(body)
    expect(back.format).toBe('page')
  })
})

describe('the page kit', () => {
  it('adds DevFlow\'s look only to pages that ask for it, once', async () => {
    const { withKit, KIT_TAG } = await import('@devflow/core/docs/pageKit')
    const plain = '<!DOCTYPE html><html><head><title>x</title></head><body></body></html>'
    expect(await withKit(plain)).toBe(plain)
    const kitted = await withKit(plain.replace('<title>', KIT_TAG + '<title>'))
    expect(kitted).toContain('<style id="devflow-kit">')
    expect(kitted).toContain('@layer devflow-kit')
    expect(kitted.indexOf('devflow-kit">')).toBeLessThan(kitted.indexOf('<title>'))
    expect(await withKit(kitted)).toBe(kitted)
  })
})

describe('files shown inside a doc', () => {
  it('finds pictures, videos and file chips, not links elsewhere', () => {
    const body = '![A \\] b](file:pic-1)\n\n::image{src="file:pic-2" width="60"}\n\n::video{src="file:clip"}\n\n[the data](file:csv) and [a site](https://a.b/file:x)'
    expect([...embeddedFiles([{ body }])]).toEqual(['pic-1', 'pic-2', 'clip', 'csv'])
  })

  it('lists docs and loose files, not what a doc or note shows, nor drawings or files put in from an editor', () => {
    const file = (id: string, extra: object = {}) => ({ id, format: 'file' as const, file: { name: `${id}.png`, mime: 'image/png', size: 1, ...extra } })
    const docs = [
      { id: 'plan', format: 'md' as const, file: null }, file('loose'), file('in-doc'), file('in-note'), file('stray', { embed: true }),
      { id: 'draw', format: 'file' as const, file: { name: 'a.excalidraw.svg', mime: 'image/svg+xml', size: 1 } },
    ]
    const texts = [{ body: '![](file:in-doc)' }, { body: 'see [x](file:in-note)' }]
    expect(listedDocs(docs, texts).map(d => d.id)).toEqual(['plan', 'loose'])
    // The open one is listed, whatever it is.
    expect(listedDocs(docs, texts, 'stray').map(d => d.id)).toEqual(['plan', 'loose', 'stray'])
  })
})

describe('where a file is kept', () => {
  const doc = (id: string, name: string, mime: string, more = {}) => ({ id, title: name, format: 'file', file: { name, mime, size: 2048, ...more } })
  const live = { project: null, plan: [], tasks: [], files: new Map([
    ['a', { doc: doc('a', 'a.pdf', 'application/pdf'), data: 'AAAA' }],
    ['b', { doc: doc('b', 'b.png', 'image/png', { store: 'drive', driveId: 'x' }), data: 'AAAA' }],
    ['c', { doc: doc('c', 'c.mp4', 'video/mp4', { store: 'photos', photosId: 'y' }), data: 'AAAA' }],
  ]) } as never
  const text = '[a.pdf](file:a)\n\n![](file:b)\n\n::image{src="file:b" width="50"}\n\n::video{src="file:c"}\n'
  it('is marked on every file, picture and video in the text', () => {
    const { html } = renderDocMarkdown(text, live)
    expect([...html.matchAll(/class="store-mark" role="img" aria-label="([^"]*)"/g)].map(m => m[1])).toEqual(['Kept in the GitHub backup', 'Kept in Google Drive', 'Kept in Google Drive', 'Kept in Google Photos'])
  })
  it('is left out of a page that stands alone, which carries its files', () => {
    expect(renderDocMarkdown(text, live, { inline: true }).html).not.toContain('store-mark')
  })
  it('says a linked file is linked', () => {
    expect(keptIn(doc('d', 'd', 'x', { store: 'drive', linked: true }) as never)).toBe('Linked from Google Drive')
  })
})
