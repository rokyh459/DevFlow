import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('every kind of window that is kept open says where its code is', () => {
  const src = join(__dirname, '../src'), read = (f: string) => readFileSync(join(src, f), 'utf8')
  const kinds = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx') && f !== join('ui', 'Windows.tsx'))
    .flatMap(f => [...read(f).matchAll(/windowKind(?:<[^(]*>)?\('([\w-]+)'/g)].map(m => [m[1], f.replace(/\.tsx$/, '')]))
  const code = Object.fromEntries([...read('app/windowCode.ts').matchAll(/^ {2}'?([\w-]+)'?: \(\) => import\('([^']+)'\)/gm)].map(m => [m[1], join('app', m[2])]))
  expect(kinds.length).toBeGreaterThan(10)
  expect(code).toEqual(Object.fromEntries(kinds))
})
