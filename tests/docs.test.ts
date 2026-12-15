import { describe, expect, it } from 'vitest'
import { parseDoc } from '../src/core/docs/format'
import { docProblems } from '../src/core/docs/validate'
import { starter, TEMPLATES, type Template } from '../src/core/docs/templates'
import { execute, project } from './helpers'

const wrap = (inner: string) => `<df-hero title="T"></df-hero><df-section title="S">${inner}</df-section>`
const problems = (inner: string) => docProblems({ format: 'html', template: 'blank', body: wrap(inner) })

describe('doc format', () => {
  it('every starter is valid in both formats', () => {
    for (const t of Object.keys(TEMPLATES) as Template[]) for (const format of ['md', 'html'] as const) {
      expect(docProblems({ format, template: t, body: starter(t, format, 'A "quoted" <title>') }), `${t} ${format}`).toEqual([])
    }
  })
  it.each([
    ['<script>alert(1)</script>', /<script> isn’t allowed/],
    ['<p onclick="x()">a</p>', /no attribute “onclick”/],
    ['<p style="color:red">a</p>', /style isn’t allowed/],
    ['<a href="javascript:alert(1)">x</a>', /links have to start/],
    ['<a href=" javascript:alert(1)">x</a>', /links have to start/],
    ['<a href="&#106;avascript:alert(1)">x</a>', /links have to start/],
    ['<img src=x onerror=alert(1)>', /<img> isn’t allowed.*df-figure/],
    ['<iframe src="https://x"></iframe>', /<iframe> isn’t allowed/],
    ['<div>a</div>', /<div> isn’t allowed/],
    ['<df-stats><p>a</p></df-stats>', /can only contain <df-stat>/],
    ['<df-stat value="1" label="a"></df-stat>', /directly inside <df-stats>/],
    ['<df-callout kind="loud">a</df-callout>', /has to be one of/],
    ['<p>a', /never closed|not closed/],
    ['<p>1 < 2</p>', /&lt;/],
  ])('refuses %s', (html, why) => expect(problems(html).join('\n')).toMatch(why))
  it('accepts every block', () => {
    expect(problems(`<p>Hi <strong>there</strong> <a href="https://x.dev">x</a><br>b</p><ul><li>a<ul><li>b</li></ul></li></ul>
      <df-stats><df-stat value="3" label="Tasks"></df-stat></df-stats><df-timeline><df-event title="A" date="May" state="done"><p>x</p></df-event></df-timeline>
      <df-steps><df-step title="One">a</df-step></df-steps><df-compare><df-option title="A" verdict="chosen">x</df-option></df-compare>
      <df-checklist><df-item done>a</df-item><df-item>b</df-item></df-checklist><df-diagram title="D">graph TD; A-->B</df-diagram>
      <df-code lang="ts">const a = b < c && d</df-code><table><thead><tr><th>a</th></tr></thead><tbody><tr><td align="right">1</td></tr></tbody></table>
      <df-roadmap></df-roadmap><df-tasks show="open"/>`)).toEqual([])
  })
  it('keeps code and diagrams exactly', () => {
    const { nodes } = parseDoc('<df-code>\na < b\n  c</df-code>')
    expect((nodes[0] as any).children).toEqual(['a < b\n  c'])
  })
  it('wants a template’s sections, in order', async () => {
    const body = starter('decision', 'md', 'x')
    expect(docProblems({ format: 'md', template: 'decision', body: body.replace('## Options', '## Choices') })[0]).toMatch(/needs these sections: Options/)
    expect(docProblems({ format: 'md', template: 'decision', body: '## Options\n## Context\n## Decision\n## Consequences' })[0]).toMatch(/in this order/)
    expect(docProblems({ format: 'md', template: 'decision', body: '```\n## Context\n```' })[0]).toMatch(/Context/)
    const p = await project()
    await expect(execute('doc.create', { projectId: p.id, title: 'x', format: 'html', body: '<p>hi</p>' })).rejects.toThrow(/DevFlow’s format/)
  })
})
