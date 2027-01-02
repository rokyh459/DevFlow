import { expect, test } from 'vitest'
import { seed } from '../../../tests/e2e/support/seed'
import { click, errors, find, github, go, into, keys, run, type, until, withApp } from './harness'

/** What only the real app shows: that its policy (apps/policy.ts) keeps strange scripts out, and lets Argon2's WebAssembly run. */
withApp()

const MASTER = 'velvet otter juggles nine lamps'
/** Into the field with this label. */
async function fill(label: string, text: string) {
  await until(label, () => run(`const l = [...document.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(arguments[0]))
    const f = l && (l.control ?? l.parentElement.querySelector('input')); f?.focus(); return !!f && document.activeElement === f`, label))
  await keys(text)
}

test('a master password is set, and opens Passwords again', async () => {
  await seed(github)
  await into('main')
  await find('Sign in with GitHub')
  await click('Use a token instead')
  await type('input[aria-label="GitHub token"], input[name="token"], input[type="password"]', 'ghp_fake')
  await click('Continue')
  await find('Relay', 'a')
  await go('passwords')
  await click('Set a master password')
  await fill('New master password', MASTER)
  await fill('The same again', MASTER)
  await click('Next')
  const parts = await until('the recovery key', () => run<string[] | null>(`const s = [...document.querySelectorAll('[aria-label="Recovery key"] span')].map(e => e.textContent); return s.length === 8 ? s : null`), 30_000)
  await fill('Its last 2 groups', parts.slice(-2).join(''))
  await run(`[...document.querySelectorAll('label')].find(l => l.textContent.includes('I keep it somewhere safe')).click()`)
  await click('Start')
  await until('the empty list', () => run(`return document.body.innerText.includes('No passwords yet')`), 30_000)
  await run('location.reload()')
  await fill('Master password', MASTER)
  await click('Unlock')
  await until('the list again', () => run(`return document.body.innerText.includes('No passwords yet')`), 30_000)
  expect(await errors()).toEqual([])
}, 180_000)

test('a script that got into the page doesn’t run', async () => {
  const ran = await run<boolean>(`const s = document.createElement('script'); s.textContent = 'window.__strange = 1'; document.head.append(s); return window.__strange === 1`)
  expect(ran).toBe(false)
})
