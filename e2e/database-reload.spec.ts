import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { EXTENSION, expect, extensionIdOf, launch, signIn, test } from './fixtures'

/**
 * Every database page reloaded with the real helper and real servers (DB_LIVE=1), which are containers on the ports in
 * SERVERS: a Redis with a hash `user:1` in db9, a PostgreSQL and a MongoDB with a database `shop` (tables `orders`,
 * collection `users`), and a MinIO with a bucket `uploads`. PAGES picks some of the pages. What is on
 * screen is taken in every frame Chrome draws, and has to be the page as it was.
 */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
const SERVERS = [
  { id: 'cache1', name: 'My cache', engine: 'redis', port: 26390 },
  { id: 'pg', name: 'My shop', engine: 'postgres', port: 25433, user: 'postgres', password: 'x', database: 'shop' },
  { id: 'mongo', name: 'My docs', engine: 'mongodb', port: 27118 },
  { id: 'files1', name: 'My files', engine: 's3', port: 29100, user: 'test', password: 'testtest1' },
]
const PAGES = (process.env.PAGES ?? 'databases caches storage caches/cache1?db=9 caches/cache1?db=9&key=user:1 caches/cache1?tab=server caches/cache1?tab=console storage/files1 storage/files1?bucket=uploads databases/pg databases/pg?db=shop databases/pg?db=shop&table=orders databases/pg?db=shop&table=orders&tab=structure databases/pg?db=shop&table=orders&tab=sql databases/pg?db=shop&tab=diagram databases/mongo?db=shop databases/mongo?db=shop&table=users').split(' ')

/** Pixels that differ by how text is smoothed in the picture and in the page: a word of difference is more. */
const SMOOTHING = 600

test.skip(!process.env.DB_LIVE, 'needs the containers')
test('a reload of a database page shows the page as it was in every frame', async ({ github }) => {
  void github
  test.setTimeout(100_000)
  const dir = mkdtempSync(join(tmpdir(), 'dfr-')), profile = join(dir, 'profile'), home = join(dir, 'home')
  for (const d of [profile, home]) mkdirSync(d)
  const env = { ...process.env, HOME: home, DEVFLOW_HOME: join(home, '.devflow'), DOCKER_CONFIG: join(homedir(), '.docker') } as Record<string, string>
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  const context = await launch(profile, env), page = await context.newPage(), app = await extensionIdOf(context)
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await signIn(page, app)
    await page.evaluate(s => chrome.storage.local.set({ devflow_db_scan: { auto: false, ignored: [] }, devflow_db_servers: s }), SERVERS.map(s => ({ user: '', password: '', database: '', host: '127.0.0.1', source: 'manual', createdAt: '2026-01-01T00:00:00Z', ...s })))
    const cdp = await context.newCDPSession(page), off: string[] = []
    let frames: { data: string; at: number }[] = []
    cdp.on('Page.screencastFrame', f => { frames.push({ data: f.data, at: f.metadata.timestamp! * 1000 }); void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }) })
    for (const path of PAGES) {
      await page.goto('about:blank')
      await page.goto(`chrome-extension://${app}/index.html#/${path}`)
      // As it is once everything has been read.
      await page.waitForTimeout(1000)
      await expect(page.locator('#snapshot, .skel, .spin')).toHaveCount(0, { timeout: 8000 })
      await page.waitForTimeout(900)
      frames = []
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
      await expect.poll(() => frames.length).toBeGreaterThan(0)
      await page.waitForTimeout(200)
      const from = Date.now()
      frames = frames.slice(-1)
      await page.reload()
      await page.waitForTimeout(2300)
      await cdp.send('Page.stopScreencast')
      const took = frames.slice(Math.max(frames.filter(f => f.at < from).length - 1, 0))
      // How much of the page (without the sidebar) differs from the first frame, for each.
      const apart = await page.evaluate(async list => {
        const pixels = async (data: string) => { const b = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(b.width, b.height).getContext('2d')!; c.drawImage(b, 0, 0); return c.getImageData(250, 0, b.width - 250, b.height).data }
        const first = await pixels(list[0]), out: number[] = []
        for (const data of list) { const p = await pixels(data); let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - first[i]) + Math.abs(p[i + 1] - first[i + 1]) + Math.abs(p[i + 2] - first[i + 2]) > 24) n++; out.push(n) }
        return out
      }, took.map(f => f.data))
      const seen = took.map((f, i) => ({ ms: Math.round(f.at - from), px: apart[i] })).filter((f, i, all) => !i || f.px !== all[i - 1].px)
      if (process.env.FRAMES) console.log(path.padEnd(48), seen.map(f => `${f.ms}ms:${f.px}`).join('  '))
      if (process.env.OUT) writeFileSync(`${process.env.OUT}/${path.replace(/\W+/g, '-')}-a.png`, Buffer.from(took[0].data, 'base64')); if (process.env.OUT) took.forEach((f, i) => { if (i && apart[i] > 60 && apart[i] !== apart[i - 1]) writeFileSync(`${process.env.OUT}/${path.replace(/\W+/g, '-')}-${i}.png`, Buffer.from(f.data, 'base64')) })
      if (apart.some(n => n > SMOOTHING)) off.push(`${path}: ${Math.max(...apart)} pixels`)
    }
    expect(off).toEqual([])
  } finally { await context.close(); rmSync(dir, { recursive: true, force: true }) }
})
