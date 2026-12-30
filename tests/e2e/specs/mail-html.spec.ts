import { alias } from '../../../scripts/lib/packages.mjs'
import { expect, test } from '@playwright/test'
import { build } from 'vite'
import { chromiumPath } from '../support/fixtures'

test.use({ launchOptions: { executablePath: chromiumPath() } })

/** What other people wrote, cleaned by the real code in a real page: DOMPurify does nothing without one. */
let code = ''
test.beforeAll(async () => {
  const out = await build({ configFile: false, resolve: { alias }, logLevel: 'silent', build: { write: false, minify: false, lib: { entry: 'packages/modules/src/google/ui/mailHtml.ts', formats: ['iife'], name: 'mail', fileName: 'mail' } } })
  code = (Array.isArray(out) ? out[0] : out as any).output[0].code
})
test.beforeEach(async ({ page }) => { await page.addScriptTag({ content: code }) })

test('reading mail drops scripts, styles, forms and every remote picture, and counts the real ones', async ({ page }) => {
  const { html, pictures } = await page.evaluate(h => (globalThis as any).mail.readingHtml(h), '<style>p{color:red}</style><p style="color:red" onclick="x()">Hi</p><script>x()</script><form><input></form><img src="https://t.example/a.gif" width="1" height="1"><img src="https://t.example/b.png" alt="Logo">')
  expect(html).not.toMatch(/script|style=|onclick|<img|<form|<input|t\.example/)
  expect(html).toContain('Logo')
  expect(pictures).toBe(1)
})

test('mail opens links outside DevFlow, and never runs one', async ({ page }) => {
  const { html } = await page.evaluate(h => (globalThis as any).mail.readingHtml(h), '<a href="https://a.example/">a</a><a href="javascript:x()">b</a>')
  expect(html).toContain('target="_blank"')
  expect(html).not.toContain('javascript:')
  expect(await page.evaluate(h => (globalThis as any).mail.originalHtml(h), '<script>x()</script><p onclick="x()">Hi</p>')).not.toMatch(/<script|onclick/)
})
