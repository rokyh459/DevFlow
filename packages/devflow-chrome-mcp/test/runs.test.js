import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'
import { fromInspect, managerOf, plain, portsIn } from '../src/local/runs.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-runs-')))
const ask = (op, more) => handleLocal({ op: `local.${op}`, ...more })
const until = async (what, ms = 10_000) => { for (const end = Date.now() + ms; ;) { const r = await what(); if (r) return r; if (Date.now() > end) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 100)) } }
const project = (name, scripts, more = {}) => { const at = path.join(top, name); mkdirSync(at, { recursive: true }); writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name, scripts, ...more })); return at }
before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))
const only = { skip: process.platform === 'win32' }

test('a server runs, says its port, and stops with everything it started', only, async () => {
  const at = project('server', { dev: 'node parent.mjs' })
  writeFileSync(path.join(at, 'server.mjs'), "import http from 'node:http'; import fs from 'node:fs'; fs.writeFileSync('pid', String(process.pid)); const s = http.createServer((q, r) => r.end('hi')).listen(0, '127.0.0.1', () => console.log('\\u001b[32mready\\u001b[0m on http://localhost:' + s.address().port + '/ é'))")
  writeFileSync(path.join(at, 'parent.mjs'), "import { spawn } from 'node:child_process'; spawn(process.execPath, ['server.mjs'], { stdio: 'inherit' })")
  await ask('link', { path: at })
  const run = await ask('start', { folder: at, dir: '', name: 'dev' })
  assert.equal(run.running, true)
  await assert.rejects(ask('start', { folder: at, dir: '', name: 'dev' }), /running already/)
  const [s] = await until(async () => { const { scripts } = await ask('scripts', { folder: at }); return scripts[0].run.ports.length && scripts })
  assert.equal(await (await fetch(`http://localhost:${s.run.ports[0]}`)).text(), 'hi')
  const first = await ask('log', { folder: at, dir: '', name: 'dev' })
  assert.match(first.text, /ready on http:\/\/localhost:\d+\/ é/)
  assert.equal((await ask('log', { folder: at, dir: '', name: 'dev', from: first.next })).text, '')
  const pid = Number(readFileSync(path.join(at, 'pid'), 'utf8'))
  const ended = await ask('stop', { folder: at, dir: '', name: 'dev' })
  assert.equal(ended.running, false); assert.equal(ended.stopped, true)
  await until(() => { try { process.kill(pid, 0); return false } catch { return true } })
})

test('a script that fails says how, and one that ends is not running', only, async () => {
  const at = project('fails', { bad: 'node -e "console.error(1234); process.exit(3)"', good: 'node -e 0' })
  await ask('link', { path: at })
  await ask('start', { folder: at, dir: '', name: 'bad' }); await ask('start', { folder: at, dir: '', name: 'good' })
  const { scripts } = await until(async () => { const r = await ask('scripts', { folder: at }); return r.scripts.every(s => s.run && !s.run.running) && r })
  assert.deepEqual(scripts.map(s => [s.name, s.run.code, s.run.stopped]), [['bad', 3, false], ['good', 0, false]])
  assert.match((await ask('log', { folder: at, dir: '', name: 'bad' })).text, /1234/)
})

test('only the project’s own scripts are run, in the folder they are in', only, async () => {
  const at = project('mono', { build: 'node -e 0' }); mkdirSync(path.join(at, 'node_modules/x'), { recursive: true }); writeFileSync(path.join(at, 'node_modules/x/package.json'), '{"scripts":{"no":"x"}}')
  project('mono/packages/api', { where: 'node -e "console.log(process.cwd())"' }); writeFileSync(path.join(at, 'package-lock.json'), '{}')
  await ask('link', { path: at })
  const { scripts } = await ask('scripts', { folder: at })
  assert.deepEqual(scripts.map(s => [s.dir, s.name, s.manager, s.run]), [['', 'build', 'npm', null], ['packages/api', 'where', 'npm', null]])
  for (const [dir, name] of [['', 'where'], ['..', 'build'], ['', 'constructor'], ['packages/api', 'build; ls']]) await assert.rejects(ask('start', { folder: at, dir, name }), /no script/)
  await assert.rejects(ask('stop', { folder: at, dir: '', name: 'build' }), /didn’t start/)
  await ask('start', { folder: at, dir: 'packages/api', name: 'where' })
  await until(async () => (await ask('log', { folder: at, dir: 'packages/api', name: 'where' })).text.includes(path.join(at, 'packages/api')))
})

test('unlinking a folder stops what runs in it', only, async () => {
  const at = project('left', { dev: 'node -e "setInterval(() => {}, 1000)"' })
  await ask('link', { path: at }); await ask('start', { folder: at, dir: '', name: 'dev' })
  await ask('unlink', { folder: at })
  await ask('link', { path: at })
  assert.equal((await ask('scripts', { folder: at })).scripts[0].run, null)
})

test('a project without a Compose file asks Docker nothing', async () => {
  const at = project('none', {}); await ask('link', { path: at })
  assert.deepEqual(await ask('containers', { folder: at }), { file: null, services: [] })
  await assert.rejects(ask('container', { folder: at, service: 'db', action: 'stop' }), /no service/)
})

test('a Compose file in a folder of the project is found, and all of it is started as a run with a log', only, async () => {
  const at = project('nested', {}), bin = path.join(top, 'bin'), said = path.join(top, 'docker-said'), was = process.env.PATH
  mkdirSync(path.join(at, 'deploy')); writeFileSync(path.join(at, 'deploy/compose.yaml'), 'services: {}\n')
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\necho "$PWD|$*" >> '${said}'\ncase "$*" in "compose config --services") echo db;; "compose up -d") echo "pulling db";; esac\n`, { mode: 0o755 })
  await ask('link', { path: at })
  process.env.PATH = `${bin}:${was}`
  try {
    const before = await ask('containers', { folder: at })
    assert.equal(before.file, 'deploy/compose.yaml'); assert.equal(before.up, null); assert.deepEqual(before.services.map(s => [s.service, s.running]), [['db', false]])
    await ask('compose', { folder: at, action: 'start' })
    const { up } = await until(async () => { const r = await ask('containers', { folder: at }); return !r.up.running && r })
    assert.equal(up.code, 0)
    assert.match((await ask('log', { folder: at, dir: up.dir, name: up.name })).text, /pulling db/)
    await ask('compose', { folder: at, action: 'stop' })
    const lines = readFileSync(said, 'utf8').split('\n')
    for (const what of ['compose up -d', 'compose stop']) assert.ok(lines.includes(`${path.join(at, 'deploy')}|${what}`), what)
    await assert.rejects(ask('compose', { folder: at, action: 'down' }), /start or stop/)
  } finally { process.env.PATH = was }
})

test('what scripts and Docker say is read right', () => {
  assert.equal(plain('\x1b[1;32mok\x1b[0m \x1b]8;;http://x\x07link\x1b]8;;\x07'), 'ok link')
  assert.deepEqual(portsIn('Local: http://localhost:\x1b[1m5173\x1b[22m/ and http://0.0.0.0:8000, http://example.com:9000, http://[::1]:5173'), [5173, 8000])
  const at = project('named', {}, { packageManager: 'pnpm@9.1.0' }); assert.equal(managerOf(at, at), 'pnpm')
  const c = { Name: '/shop-db-1', Config: { Image: 'postgres:17', Env: ['POSTGRES_PASSWORD=secret'], Labels: { 'com.docker.compose.service': 'db', 'com.docker.compose.project.working_dir': '/shop' } }, State: { Running: true, StartedAt: 'x', Health: { Status: 'healthy' } }, NetworkSettings: { Ports: { '5432/tcp': [{ HostPort: '5432' }, { HostPort: '5432' }], '1/tcp': null } } }
  assert.deepEqual(fromInspect(c), { service: 'db', dir: '/shop', container: 'shop-db-1', image: 'postgres:17', running: true, health: 'healthy', startedAt: 'x', code: null, ports: [5432] })
  assert.ok(existsSync(top))
})
