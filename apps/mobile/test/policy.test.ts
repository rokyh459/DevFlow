import { expect, it } from 'vitest'
import { appPolicy } from '../../policy'

const page = (html: string) => {
  const { transformIndexHtml } = appPolicy() as unknown as { transformIndexHtml: { handler: (html: string) => string } }
  return transformIndexHtml.handler(html)
}

it('the pages of the desktop and Android apps run no scripts but their own', () => {
  const html = page('<head><meta charset="UTF-8" /><script src="/a.js"></script></head>'), policy = /content="([^"]+)"/.exec(html)?.[1] ?? ''
  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval';")
  expect(policy).toContain("object-src 'none'")
  expect(policy).toMatch(/connect-src [^;]*https:\/\/api\.github\.com[^;]* ipc: /)
  // Before any script, or that one isn't held to it.
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'))
  expect(() => page('<head></head>')).toThrow()
})
