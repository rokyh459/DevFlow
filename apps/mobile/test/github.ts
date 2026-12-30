/** The tests' GitHub with an account in use, for a phone: `npx vite-node apps/mobile/test/github.ts`, then `adb reverse tcp:4599 tcp:4599`. */
import { createServer } from 'node:http'
// First: it brings the database that everything else opens.
import { seed } from '../../../tests/e2e/support/seed'
import { execute } from '@devflow/core/actions/registry'
import '@devflow/modules/routine/actions/routine'
import { GitHub } from '@devflow/core/github/client'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { FakeGitHub } from '../../../tests/support/fakeGitHub'

const gh = new FakeGitHub()
await seed(gh)
const make = (routine: object, habits: object[]) => execute('routine.make', { routine, habits }, { via: 'ui', actor: gh.login } as never)
await make({ title: 'Morning', icon: '🌅', time: '07:00', remind: 0 }, [{ title: 'Drink a glass of water' }, { title: 'Stretch', minutes: 10 }, { title: 'Read', measure: 'timer', target: 20 }])
await make({ title: 'Work', icon: '💻', time: '09:30', remind: 0 }, [{ title: 'Plan the three things that matter today' }, { title: 'Glasses of water', measure: 'amount', target: 6, unit: 'glasses' }, { title: 'Snacks', measure: 'avoid', target: 2 }])
await make({ title: 'Evening', icon: '🌙', time: '21:30', remind: 0 }, [{ title: 'Weight', measure: 'number', unit: 'kg' }, { title: 'Phone out of the bedroom' }])
// On their own, so their reminders have a Done button.
for (const [title, time] of [['Take vitamins', '08:15'], ['Go for a walk', '18:20']]) await execute('habit.create', { title, time, remind: 0 }, { via: 'ui', actor: gh.login } as never)
await syncBackup(new GitHub('t', gh.fetch))

createServer(async (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' }
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*' }); return void res.end() }
  // Where the backup stands, for sync.mjs.
  if (req.url === '/_test/head') return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ head: [...gh.repos].filter(([n]) => n.includes('devflow-backup')).map(([, r]) => [...r.refs.values()].join()).join() }))
  let body = ''
  for await (const chunk of req) body += chunk
  const r = await gh.respond(req.method!, req.url!, body ? JSON.parse(body) : undefined, String(req.headers.accept ?? ''))
  res.writeHead(r.status, { ...cors, 'Content-Type': r.text !== undefined ? 'text/html' : 'application/json' })
  res.end([204, 205].includes(r.status) ? undefined : r.text !== undefined ? r.text : JSON.stringify(r.body ?? {}))
}).listen(4599, '127.0.0.1', () => console.log('GitHub is on 4599'))
