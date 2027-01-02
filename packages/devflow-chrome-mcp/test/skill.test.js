import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..'), MARK = '.installed-by-devflow'

/** An installed helper and a home folder of its own, so the skills of whoever runs this are never touched. */
function place() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'dfs-')), home = path.join(tmp, '.devflow'), app = path.join(home, 'app')
  for (const part of ['src', 'skills', 'package.json']) cpSync(path.join(root, part), path.join(app, part), { recursive: true })
  const env = { PATH: process.env.PATH, HOME: tmp, USERPROFILE: tmp, DEVFLOW_HOME: home }
  const node = code => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as s from ${JSON.stringify(path.join(app, 'src', 'skill.js'))}; console.log(JSON.stringify(${code}))`], { env, encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    return JSON.parse(run.stdout)
  }
  const dir = agent => path.join(tmp, `.${agent}`, 'skills', 'devflow')
  return {
    tmp, app, home, node, dir,
    text: agent => readFileSync(path.join(dir(agent), 'SKILL.md'), 'utf8'),
    start: () => spawnSync(process.execPath, [path.join(app, 'src', 'update.js'), ''], { env }),
    done: () => rmSync(tmp, { recursive: true, force: true }),
  }
}

test('the skill goes to Claude Code, and to Codex when it is installed', { skip: process.platform === 'win32' }, () => {
  const p = place()
  try {
    assert.deepEqual(p.node("s.installSkills(['claude', 'codex'])").map(a => a.name), ['Claude Code'])
    assert.equal(existsSync(path.join(p.tmp, '.codex')), false)
    mkdirSync(path.join(p.tmp, '.codex'))
    assert.deepEqual(p.node("s.installSkills(['codex'])"), [{ name: 'Codex', dir: p.dir('codex'), done: true }])
    assert.match(p.text('codex'), /^---\nname: devflow/)
    assert.ok(existsSync(path.join(p.dir('codex'), 'references', 'docs.md')))
    assert.deepEqual(p.node('s.removeSkills()'), ['Claude Code', 'Codex'])
    assert.equal(existsSync(p.dir('codex')), false)
  } finally { p.done() }
})

test('a helper of another build brings the skill up to date, and only the one it put there', { skip: process.platform === 'win32' }, () => {
  const p = place()
  try {
    mkdirSync(p.dir('codex'), { recursive: true })
    writeFileSync(path.join(p.dir('codex'), 'SKILL.md'), 'my own')
    assert.deepEqual(p.node("s.installSkills(['claude', 'codex'])").map(a => a.done), [true, false])
    writeFileSync(path.join(p.app, 'skills', 'devflow', 'SKILL.md'), 'newer')
    writeFileSync(path.join(p.app, 'build.json'), JSON.stringify({ hash: 'two' }))
    p.start()
    assert.equal(p.text('claude'), 'newer')
    assert.match(readFileSync(path.join(p.dir('claude'), MARK), 'utf8'), / two\n$/)
    assert.equal(p.text('codex'), 'my own')
    assert.match(readFileSync(path.join(p.home, 'host.log'), 'utf8'), /updated the skill in/)
    assert.deepEqual(p.node('s.refreshSkills()'), [])
    assert.deepEqual(p.node('s.removeSkills()'), ['Claude Code'])
    assert.equal(p.text('codex'), 'my own')
  } finally { p.done() }
})

test('a skill that was taken away is not put back', { skip: process.platform === 'win32' }, () => {
  const p = place()
  try {
    p.start()
    assert.equal(existsSync(p.dir('claude')), false)
  } finally { p.done() }
})
