import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * A build has one backend, and nothing of the other: `node scripts/checks/backend.mjs <folder> <github|api>`.
 * Looks for texts only one of them has.
 */
const [dir, has] = process.argv.slice(2)
const MARKS = { github: ['devflow-backup'], api: ['/v1/auth/token'] }
if (!dir || !MARKS[has]) { console.error('Usage: node scripts/checks/backend.mjs <folder of a build> <github|api>'); process.exit(2) }
const code = readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js')).map(f => [f, readFileSync(join(dir, f), 'utf8')])
let wrong = 0
for (const [name, marks] of Object.entries(MARKS)) for (const mark of marks) {
  const found = code.filter(([, text]) => text.includes(mark)).map(([f]) => f)
  if (name === has ? !found.length : found.length) { wrong++; console.error(`✗ ${name}: "${mark}" ${name === has ? 'is missing' : `is in ${found.join(', ')}`}`) }
}
if (wrong) process.exit(1)
console.log(`✓ ${dir} has the ${has} backend and no other`)
