import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { addProblem, browserName, bugText, cleanUrl, MAX_PROBLEMS, problemOf, type Problem } from '@devflow/core/bug/report'

test('an address keeps its place and loses what signs somebody in', () => {
  expect(cleanUrl('https://me:pw@shop.test/orders?id=7&access_token=abc#/list')).toBe('https://shop.test/orders?id=7&access_token=…#/list')
  expect(cleanUrl('https://shop.test/back#access_token=abc&state=1')).toBe('https://shop.test/back')
  expect(cleanUrl('not an address')).toBe('not an address')
})

test('what a page says is checked, cut and cleaned', () => {
  for (const bad of [null, 'x', {}, { kind: 'other', text: 'a' }, { kind: 'error', text: 5 }, { kind: 'error', text: '  ' }]) expect(problemOf(bad)).toBeNull()
  expect(problemOf({ kind: 'request', text: 'GET https://a.test/x?token=abc answered 500', extra: 1 })).toEqual({ kind: 'request', text: 'GET https://a.test/x?token=… answered 500', count: 1 })
  expect(problemOf({ kind: 'error', text: 'a', at: 'at pay (https://a.test/app.js?key=abc:20:5)' })!.at).toBe('at pay (https://a.test/app.js?key=…:20:5)')
  expect(problemOf({ kind: 'request', text: 'http://127.0.0.1:4710 failed' })!.text).toBe('http://127.0.0.1:4710/ failed')
  expect(problemOf({ kind: 'error', text: 'y'.repeat(9000) })!.text).toHaveLength(6000)
})

test('the same problem is counted, and the list has an end', () => {
  const p: Problem = { kind: 'error', text: 'a', count: 1 }
  expect(addProblem(addProblem([], p), p)).toEqual([{ ...p, count: 2 }])
  let list: Problem[] = []
  for (let i = 0; i < MAX_PROBLEMS + 5; i++) list = addProblem(list, { ...p, text: `${i}` })
  expect(list).toHaveLength(MAX_PROBLEMS)
})

test('the browser and its system are named', () => {
  const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
  expect(browserName(chrome)).toBe('Chrome 143 on Linux')
  expect(browserName(chrome.replace('X11; Linux x86_64', 'Windows NT 10.0; Win64; x64') + ' Edg/142.0.0.0')).toBe('Edge 142 on Windows')
  expect(browserName('curl')).toBe('An unknown browser')
})

test('a report says what happened, where, and what went wrong; a page can’t break out of the block', () => {
  const text = bugText({ url: 'https://shop.test/?key=1', page: { width: 1280, height: 800, scale: 1.5, language: 'en' }, agent: 'Chrome/143 Linux', at: '2026-12-23T10:00:00Z' },
    { what: ' It broke ', problems: [{ kind: 'error', text: '```\n# Not a heading', at: 'app.js:1:2', count: 3 }], shot: 'abc' })
  expect(text).toMatch(/^It broke\n\n!\[Screenshot\]\(file:abc\)\n\n- Page: <https:\/\/shop\.test\/\?key=…>\n- Browser: Chrome 143 on Linux\n- Window: 1280 × 800, at 150%\n- Seen: /)
  expect(text).toContain('````text\nError: ```\n# Not a heading\n    app.js:1:2 (3 times)\n````')
  expect(bugText({ url: 'https://shop.test/', page: null, agent: '', at: '2026-12-23T10:00:00Z' }, { what: '', problems: [] })).not.toContain('What went wrong')
})

test('Chrome may be asked for any site when recording, and none is taken beforehand', () => {
  const text = readFileSync('apps/extension/manifest.json', 'utf8'), manifest = JSON.parse(text)
  // A key written twice is valid JSON, and the first one is lost.
  expect(text.match(/"optional_host_permissions"/g)).toHaveLength(1)
  expect(manifest.optional_host_permissions).toEqual(expect.arrayContaining(['http://*/*', 'https://*/*']))
  expect(manifest.host_permissions).toEqual(['https://api.github.com/*', 'https://github.com/login/*'])
  expect(manifest.permissions).toContain('scripting')
})
