import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { findUpdate } from '../src/update.js'

const root = path.resolve(import.meta.dirname, '..'), ID = 'a'.repeat(32), origin = `chrome-extension://${ID}/`
const json = (file, value) => writeFileSync(file, JSON.stringify(value))
const pack = (dir, version, hash) => {
  mkdirSync(dir, { recursive: true })
  for (const part of ['bin', 'src']) cpSync(path.join(root, part), path.join(dir, part), { recursive: true })
  json(path.join(dir, 'package.json'), { name: 'devflow-chrome-mcp', type: 'module', version })
  if (hash) json(path.join(dir, 'build.json'), { hash })
}

test('an update is another build, not older, from the extension that started the helper', () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'dfu-')), app = path.join(tmp, 'app'), folder = path.join(tmp, 'ext')
  try {
    pack(app, '0.6.0', 'one')
    const find = (version, hash, id = ID) => { rmSync(folder, { recursive: true, force: true }); pack(path.join(folder, 'helper'), version, hash); return findUpdate(origin, app, [{ id, folder }])?.version }
    assert.equal(find('0.6.1', 'two'), '0.6.1')
    assert.equal(find('0.10.0', 'two'), '0.10.0')
    assert.equal(find('0.6.0', 'two'), '0.6.0')
    assert.equal(find('0.6.0', 'one'), undefined)
    assert.equal(find('0.5.9', 'two'), undefined)
    assert.equal(find('0.7.0', 'two', 'b'.repeat(32)), undefined)
    assert.equal(findUpdate('https://example.com/', app, [{ id: ID, folder }]), null)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})

test('the installed helper replaces itself, then runs as the new one', { skip: process.platform !== 'linux' }, async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'dfu-')), home = path.join(tmp, 'home'), app = path.join(home, 'app'), folder = path.join(tmp, 'ext')
  let host
  try {
    pack(app, '0.6.0', 'one')
    const next = path.join(folder, 'helper')
    pack(next, '0.7.0', 'two')
    mkdirSync(path.join(next, 'vendor', 'mongodb'), { recursive: true }); writeFileSync(path.join(next, 'vendor', 'mongodb', 'index.js'), '')
    const profile = path.join(tmp, 'config', 'google-chrome', 'Profile 1'); mkdirSync(profile, { recursive: true })
    json(path.join(folder, 'manifest.json'), { name: 'DevFlow' })
    json(path.join(profile, 'Preferences'), { extensions: { settings: { [ID]: { path: folder } } } })
    host = spawn(process.execPath, [path.join(app, 'bin', 'devflow-mcp.js'), 'host', origin], { env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, 'config'), DEVFLOW_HOME: home, CLAUDE_CONFIG_DIR: '', CODEX_HOME: '' }, stdio: ['pipe', 'pipe', 'inherit'] })
    const said = () => { try { return readFileSync(path.join(home, 'host.log'), 'utf8') } catch { return '' } }
    for (let i = 0; i < 100 && !/listening/.test(said()); i++) await new Promise(r => setTimeout(r, 100))
    assert.match(said(), /updated itself to 0\.7\.0[^]*listening/)
    assert.equal(JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')).version, '0.7.0')
    assert.ok(existsSync(path.join(app, 'node_modules', 'mongodb', 'index.js')))
    assert.deepEqual(readdirSync(home).filter(n => n.startsWith('app')), ['app'])
  } finally { host?.stdin.end(); await new Promise(r => (host ? host.once('exit', r) : r())); rmSync(tmp, { recursive: true, force: true }) }
})

test('the desktop app sets it up by itself: no older helper over a newer one, and a Node.js that stays', { skip: process.platform !== 'linux' }, () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'dfu-')), home = path.join(tmp, 'home'), app = path.join(home, 'app'), own = path.join(tmp, 'bundle')
  try {
    mkdirSync(path.join(tmp, 'config', 'chromium'), { recursive: true })
    pack(own, '0.7.0', 'app'); mkdirSync(path.join(own, 'skills')); mkdirSync(path.join(own, 'vendor', 'mongodb'), { recursive: true })
    const run = extra => spawnSync(process.execPath, [path.join(own, 'bin', 'devflow-mcp.js'), 'install', '--from-app'], { env: { PATH: process.env.PATH, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, 'config'), DEVFLOW_HOME: home, ...extra }, encoding: 'utf8' })
    const version = () => JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')).version
    const launcher = () => readFileSync(path.join(home, 'devflow-mcp-host'), 'utf8')
    assert.equal(run().status, 0)
    assert.equal(version(), '0.7.0')
    assert.ok(launcher().includes(process.execPath))
    const manifest = JSON.parse(readFileSync(path.join(tmp, 'config', 'chromium', 'NativeMessagingHosts', 'com.devflow.mcp.json'), 'utf8'))
    assert.deepEqual([manifest.path, manifest.allowed_origins], [path.join(home, 'devflow-mcp-host'), ['chrome-extension://kfdgjlelbchnjeakddeobnobocoologa/']])
    json(path.join(app, 'package.json'), { name: 'devflow-chrome-mcp', type: 'module', version: '0.8.0' })
    assert.equal(run({ APPIMAGE: '/somewhere/DevFlow.AppImage' }).status, 0)
    assert.equal(version(), '0.8.0')
    const kept = path.join(home, 'runtime', path.basename(process.execPath))
    assert.ok(launcher().includes(kept))
    assert.equal(spawnSync(kept, ['-v'], { encoding: 'utf8' }).stdout.trim(), process.version)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
})
