import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { applyChange, blobSha, projectRoot, projectSkills, readProject, remoteOf, safePath } from '../src/projectSkills.js'

const repo = () => { const dir = mkdtempSync(path.join(tmpdir(), 'devflow-skills-')); execFileSync('git', ['init', '-q', dir]); return dir }
const says = body => ({ content: [{ type: 'text', text: JSON.stringify(body) }] })

test('finds the repo a folder is in, and its remote', () => {
  const dir = repo()
  mkdirSync(path.join(dir, 'a/b'), { recursive: true })
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'git@github.com:octo/app.git'])
  assert.equal(projectRoot(path.join(dir, 'a/b')), dir)
  assert.equal(remoteOf(dir), 'octo/app')
  assert.throws(() => projectRoot(path.join(dir, 'none')), /no folder/)
})

test('writes only where skills are kept', () => {
  const dir = repo()
  for (const bad of ['../x', 'src/x', 'docs/ai/skills/../../../x', '/etc/x', 'docs/ai/skills/a/.git/config', 'docs/ai/skills/a\\..\\x', 'AGENTS.md/x', '.claude/settings.json', '', null]) {
    assert.throws(() => safePath(dir, bad), /doesn’t write to/, String(bad))
  }
  assert.equal(safePath(dir, 'AGENTS.md'), path.join(dir, 'AGENTS.md'))
})

test('never writes through a link, and changes nothing when one path is refused', () => {
  const dir = repo(), outside = mkdtempSync(path.join(tmpdir(), 'devflow-out-'))
  mkdirSync(path.join(dir, '.claude/skills'), { recursive: true })
  symlinkSync(outside, path.join(dir, '.claude/skills/x'))
  const good = { path: 'docs/ai/skills/a/SKILL.md', data: Buffer.from('a') }
  assert.throws(() => applyChange(dir, [good, { path: '.claude/skills/x/SKILL.md', data: Buffer.from('x') }], []), /is a link/)
  assert.equal(existsSync(path.join(dir, 'docs')), false)
  assert.deepEqual(readdirSync(outside), [])
  assert.equal(readProject(dir).pointers['.claude/skills/x/SKILL.md'], '0'.repeat(40))
})

test('git and DevFlow name a file the same', () => {
  const dir = repo()
  writeFileSync(path.join(dir, 'f'), 'héllo\n')
  assert.equal(blobSha(readFileSync(path.join(dir, 'f'))), execFileSync('git', ['hash-object', path.join(dir, 'f')]).toString().trim())
})

test('writes nothing when a file didn’t arrive whole', async () => {
  const dir = repo()
  const call = async name => (name === 'skill_project'
    ? says({ writes: [{ path: 'AGENTS.md', text: 'x' }, { path: 'docs/ai/skills/a/SKILL.md', from: { repo: 'o/r', sha: 'a'.repeat(40) }, mode: '100644' }], deletes: [], answer: {} })
    : says({ data: Buffer.from('other').toString('base64') }))
  await assert.rejects(projectSkills({ do: 'add' }, call, dir), /didn’t arrive whole/)
  assert.equal(existsSync(path.join(dir, 'AGENTS.md')), false)
})
