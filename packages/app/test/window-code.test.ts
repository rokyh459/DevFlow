import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'

it('every kind of window that is kept open says where its code is', () => {
  const src = join(__dirname, '../..'), read = (f: string) => readFileSync(join(src, f), 'utf8')
  const kinds = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(f => /^(kit|modules|app)\/src\/.*\.tsx$/.test(f))
    .flatMap(f => [...read(f).matchAll(/windowKind(?:<[^(]*>)?\('([\w-]+)'/g)].map(m => [m[1], f.replace(/\.tsx$/, '')]))
  const listed = (file: string, text = read(file)) => [...text.matchAll(/^ *'?([\w-]+)'?: \(\) => import\('([^']+)'\),?$/gm)].map(m => [m[1], m[2].startsWith('@devflow/') ? m[2].replace(/^@devflow\/([^/]+)/, '$1/src') : join(dirname(file), m[2])])
  // A module lists its own.
  const modules = readdirSync(join(src, 'modules/src'), { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== 'system').map(d => join('modules/src', d.name, 'ui/index.tsx'))
  const code = Object.fromEntries([...listed('app/src/shell/windowCode.ts'), ...modules.flatMap(f => listed(f, /^ {2}windows: \{\n([\s\S]*?)^ {2}\}/m.exec(read(f))?.[1] ?? ''))])
  expect(kinds.length).toBeGreaterThan(10)
  expect(code).toEqual(Object.fromEntries(kinds))
})
