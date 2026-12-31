import { globSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// Each of these once made scrolling and every tooltip style the whole page again: 35 frames a second instead of 60.
const files = globSync('{packages/{core,ui,kit,modules,app}/src,apps/mobile/web}/**/*.css').map(f => [f, readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')] as const)

test('nothing on the root watches the whole page (:has on html or body): useMark sets a mark there instead', () => {
  expect(files.length).toBeGreaterThan(20)
  for (const [file, css] of files) expect(css.match(/(?:^|[\s,}])(?:html|body|:root)(?:\[[^\]]*\]|\.[\w-]+)*:has\([^{]*/g) ?? [], file).toEqual([])
})

test('what changes while a page scrolls isn’t inherited', () => {
  const all = files.map(([, css]) => css).join('\n')
  for (const name of ['--head', '--fade-top', '--fade-bottom', '--fade-left', '--fade-right']) expect(all).toMatch(new RegExp(`@property ${name} \\{[^}]*inherits: false`))
})
