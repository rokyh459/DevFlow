import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'
import { shorten } from '../src/local/lighthouseShort.js'
import { fakeNpm, lhr } from './fakes/lighthouse.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-lh-'))), bin = path.join(top, 'bin'), root = path.join(top, 'home/lighthouse')
const ask = (op, more) => handleLocal({ op: `local.${op}`, ...more })
async function ended(ms = 20_000) {
  for (const end = Date.now() + ms; ;) {
    const s = await ask('lhState')
    if (!s.job?.running) return s
    if (Date.now() > end) throw new Error('waited too long')
    await new Promise(r => setTimeout(r, 60))
  }
}
const run = async (paths, more) => { await ask('lhRun', { urls: paths.map(p => `http://shop.test${p}`), ...more }); return ended() }
const left = () => readdirSync(root).filter(n => n.startsWith('profile-') || n.endsWith('.new'))
const windows = process.platform === 'win32' && 'the fake npm is a Unix script'
before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home'); process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}` })
after(() => rmSync(top, { recursive: true, force: true }))

test('it is fetched once, when asked, and says why it couldn’t be', { skip: windows }, async () => {
  assert.deepEqual((({ installed, job }) => ({ installed, job }))(await ask('lhState')), { installed: false, job: null })
  await assert.rejects(ask('lhRun', { urls: ['http://shop.test/'] }), /isn’t on this computer yet/)
  fakeNpm(bin, { fails: 'npm error code ENOTFOUND\n' })
  await ask('lhInstall')
  const no = await ended()
  assert.equal(no.installed, false); assert.match(no.job.error, /couldn’t reach the internet/)
  fakeNpm(bin)
  assert.equal((await ask('lhInstall')).job.kind, 'install')
  await assert.rejects(ask('lhInstall'), /busy/)
  const yes = await ended()
  assert.equal(yes.installed, true); assert.equal(yes.job.error, null); assert.deepEqual(left(), [])
})

test('a page is looked at, and its whole report kept', { skip: windows }, async () => {
  const { job } = await run(['/?q=1'], { device: 'phone' })
  assert.equal(job.error, null); assert.equal(job.done.length, 1)
  const { result } = await ask('lhRead', { id: job.done[0].id })
  assert.equal(result.url, 'http://shop.test/?q=1'); assert.equal(result.scores.performance, 91); assert.equal(result.device, 'phone')
  assert.match((await ask('lhReport', { id: job.done[0].id })).html, /shop\.test/)
  assert.deepEqual(left(), [])
  if (process.platform !== 'win32') assert.equal(statSync(path.join(root, 'job/job.json')).mode & 0o777, 0o600)
  const three = await run(['/'], { device: 'computer', times: 3 })
  assert.equal((await ask('lhRead', { id: three.job.done[0].id })).result.scores.performance, 97)
  await ask('lhForget', { host: 'shop.test' })
  assert.equal((await ask('lhRead', { id: job.done[0].id })).result, null)
})

test('one that doesn’t open is said, and doesn’t hold up the others', { skip: windows }, async () => {
  assert.match((await run(['/down'])).job.error, /didn’t open/)
  const { job } = await run(['/down', '/fast'])
  assert.equal(job.error, null); assert.match(job.done[0].error, /didn’t open/); assert.ok(job.done[1].id)
})

test('it can be stopped, does one thing at a time, and is known to be gone when it ends without a word', { skip: windows }, async () => {
  await ask('lhRun', { urls: ['http://shop.test/slow'] })
  await assert.rejects(ask('lhRun', { urls: ['http://shop.test/'] }), /busy/)
  const { job } = await ask('lhStop')
  assert.equal(job.running, false); assert.equal(job.stopped, true); assert.deepEqual(left(), [])
  const at = path.join(root, 'job')
  rmSync(at, { recursive: true }); mkdirSync(at)
  writeFileSync(path.join(at, 'job.json'), JSON.stringify({ id: 'x', kind: 'run', at: '2020-01-01T00:00:00Z', urls: [] }))
  assert.match((await ask('lhState')).job.error, /before it was done/)
})

test('only addresses of websites, and only results of its own', async () => {
  for (const urls of [['file:///etc/passwd'], ['chrome://settings'], [], 'http://a.test', Array(51).fill('http://a.test')]) await assert.rejects(ask('lhRun', { urls }), /yet|Give 1 to 50/)
  for (const id of ['../../databases', '', null]) await assert.rejects(ask('lhRead', { id }), /no such result/)
})

test('a result keeps where each check failed, and leaves out what didn’t apply', () => {
  const s = shorten(lhr()), by = id => s.checks.find(c => c.id === id)
  assert.deepEqual(s.scores, { performance: 91, accessibility: 38, 'best-practices': 92, seo: 73 })
  assert.deepEqual(s.metrics.map(m => m.id), ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'])
  assert.equal(by('render-blocking-insight').ms, 1800); assert.match(by('render-blocking-insight').places[0].url, /slow\.js/)
  assert.equal(by('image-alt').places[0].at, 'body > img'); assert.equal(by('image-alt').places[0].text, 'Element does not have an alt attribute'); assert.equal(by('focus-traps').state, 'manual')
  assert.equal(by('interactive'), undefined); assert.ok(s.film.length)
  const many = lhr(), items = many.audits['image-alt'].details.items
  many.audits['image-alt'].details.items = Array(30).fill(items[0])
  assert.deepEqual((c => [c.places.length, c.more])(shorten(many).checks.find(c => c.id === 'image-alt')), [20, 10])
})
