import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

/*
 * All three apps have to build with DevFlow's server behind them (packages/backend/src/api), though today's builds keep everything on GitHub:
 * else one breaks and nobody sees it before the server is there. One after the other, in build/server/, away from the real builds.
 * Only some of them: `npm run check:server -- desktop mobile`.
 */
const env = { ...process.env, DEVFLOW_BACKEND: 'api', VITE_API_URL: 'https://api.example.test' }
const run = (cmd, args) => spawnSync(cmd, args, { env, encoding: 'utf8', shell: process.platform === 'win32' })
const APPS = ['extension', 'desktop', 'mobile'], asked = process.argv.slice(2)
if (asked.some(a => !APPS.includes(a))) { console.error(`The apps are ${APPS.join(', ')}.`); process.exit(2) }
let wrong = 0
for (const app of asked.length ? asked : APPS) {
  const out = resolve('build/server', app)
  const built = run('npx', ['vite', 'build', '--config', `apps/${app}/vite.config.ts`, '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'])
  const said = built.status === 0 ? run('node', ['scripts/checks/backend.mjs', out, 'api']) : built
  if (said.status === 0) console.log(`✓ ${app}`)
  else { wrong++; console.error(`✗ ${app}\n${said.stdout ?? ''}${said.stderr ?? ''}${said.error ?? ''}`) }
}
if (wrong) process.exit(1)
