import { expect, it, vi } from 'vitest'
import { AGENT_TYPES } from '@devflow/core/model/schemas'
import { entryOf } from '@devflow/core/secrets/entry'
import { undoRun } from '@devflow/core/actions/registry'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { addEntries, saveEntry } from '../src/passwords/store/entries'
import { prepare } from '../src/passwords/store/master'
import { ctx, db, execute, project, task } from '../../../tests/support/helpers'

vi.setConfig({ testTimeout: 60_000 }) // Argon2 is slow on purpose
const MASTER = 'velvet otter juggles nine lamps', NOBODY = '01JZZZZZZZZZZZZZZZZZZZZZZZ'
const tools = agentTools({ openPage: () => {} })
const say = async (name: string, input: unknown) => {
  const said = await runTool(tools, name, input, { name: 'Claude', session: 's' }).catch((e: Error) => ({ content: [{ text: e.message }] }))
  return said.content.map(c => ('text' in c ? c.text : '')).join('\n')
}

it('no tool tells an agent that there is a password, or lets it touch one', async () => {
  await (await prepare(MASTER)).keep()
  const p = await project()
  const [kept, gone] = await addEntries([{ projectId: p.id, entry: entryOf({ title: 'Hush', fields: { password: 'hush-one' } }) }, { projectId: p.id, entry: entryOf({ title: 'Hush two' }) }])
  await saveEntry(kept, p.id, e => ({ ...e!, notes: 'more' }))
  await execute('secret.delete', { id: gone })
  await task(p.id, 'Seen')
  const before = JSON.stringify(await db.secrets.toArray()), names = toolList(tools).map(t => t.name)
  expect(names.length).toBeGreaterThan(40)
  expect(AGENT_TYPES).not.toContain('secret')
  for (const name of names) {
    // Asked about everything.
    for (const input of [{}, { projectId: p.id }, { project: p.id }, { id: p.id }, { query: 'hush' }, { query: 'password' }, { type: 'secret' }, { limit: 200 }]) {
      const text = await say(name, input)
      const words = [kept, gone, 'hush', 'secrets', 'Added a password', 'Changed a password', 'password to Trash']
      for (const word of words) expect(text.toLowerCase(), `${name} ${JSON.stringify(input)}`).not.toContain(word.toLowerCase())
    }
    // Asked about one by its id: the same answer as for an id that isn't there.
    for (const id of [kept, gone]) for (const make of [(x: string) => ({ id: x }), (x: string) => ({ ids: [x] }), (x: string) => ({ type: 'secret', id: x })]) {
      expect((await say(name, make(id))).replaceAll(id, NOBODY), name).toBe(await say(name, make(NOBODY)))
    }
  }
  expect(JSON.stringify(await db.secrets.toArray())).toBe(before)
}, 60_000)

it('nor that there are reminders of them, once the person changed those', async () => {
  await execute('notify.prefs.update', { kinds: { 'app.secret_due': { on: false }, 'app.task_due': { popup: false } } })
  const text = await say('notifications', { settings: true }) + await say('activity', {})
  expect(text).toContain('app.task_due')
  expect(text).not.toMatch(/password|secret_due/i)
})

it('what an agent undoes is never a password', async () => {
  await (await prepare(MASTER)).keep()
  const [id] = await addEntries([{ projectId: null, entry: entryOf({ title: 'A' }) }])
  const { runId } = await execute('secret.delete', { id })
  expect(await say('undo', { runId })).not.toContain('assword')
  expect((await db.secrets.get(id))!.deletedAt).toBeTruthy()
  await undoRun(runId!)
  expect((await db.secrets.get(id))!.deletedAt).toBeNull()
})

it('nor is an agent told that the person undid something with one', async () => {
  await (await prepare(MASTER)).keep()
  const [id] = await addEntries([{ projectId: null, entry: entryOf({ title: 'A' }) }])
  await undoRun((await execute('secret.delete', { id })).runId!)
  expect((await db.activity.toArray()).map(a => a.summary).join()).toContain('Undid')
  expect(await say('activity', {})).not.toMatch(/password|Undid/i)
})

it('the backup’s repo isn’t read for an agent, by name or by search', async () => {
  ctx.gh.addRepo('octo/devflow-backup', { files: { 'passwords.json': 'ring' } })
  await db.backup.put({ id: 'backup', owner: 'octo', repo: 'devflow-backup', branch: 'main' } as never)
  for (const what of ['file', 'files', 'commits']) expect(await say('repo_read', { projectId: 'Octo/DevFlow-Backup', what, path: 'passwords.json' })).toContain('is a DevFlow backup')
  const code = (repo: string) => ({ path: 'passwords.json', html_url: 'u', repository: { full_name: repo }, text_matches: [] })
  ctx.gh.me.found = { code: [code('octo/devflow-backup'), code('ana/shop')] }
  const found = await say('github_account', { what: 'search', kind: 'code', find: 'ring' })
  expect(found).toContain('ana/shop')
  expect(found).not.toContain('octo/devflow-backup')
})
