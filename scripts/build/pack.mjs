/**
 * Packs what Tauri made for Linux tighter, with nothing in it changed: `node scripts/build/pack.mjs <.deb or .AppImage>…`.
 * Tauri always uses gzip for a .deb, and small blocks for an AppImage. `npm run desktop:build` does this by itself.
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { maxBuffer: 2 ** 30, stdio: ['pipe', 'pipe', 'inherit'], ...options })
  if (r.error || r.status !== 0) throw new Error(`${command} failed: ${r.error?.message ?? r.status}`)
  return r.stdout
}

/** A .deb is an `ar` archive of three files. Their order and names have to stay. */
function readAr(bytes) {
  const out = []
  for (let at = 8; at < bytes.length;) {
    const head = bytes.subarray(at, at + 60).toString('latin1'), size = Number(head.slice(48, 58))
    out.push({ name: head.slice(0, 16).trim().replace(/\/$/, ''), head, data: bytes.subarray(at + 60, at + 60 + size) })
    at += 60 + size + (size % 2)
  }
  return out
}
const writeAr = files => Buffer.concat([Buffer.from('!<arch>\n'), ...files.flatMap(({ name, head, data }) =>
  [Buffer.from(name.padEnd(16) + head.slice(16, 48) + String(data.length).padEnd(10) + '`\n', 'latin1'), data, Buffer.alloc(data.length % 2, '\n')])])

async function packDeb(file) {
  const files = readAr(await readFile(file)), data = files.find(f => f.name === 'data.tar.gz')
  if (!data) return
  data.data = run('xz', ['-9e', '-c'], { input: gunzipSync(data.data) })
  data.name = 'data.tar.xz'
  await writeFile(file, writeAr(files))
}

/** In the tool that Tauri fetched to make the AppImage. */
async function mksquashfs(dir) {
  const cache = path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'tauri')
  const plugin = (await readdir(cache, { recursive: true })).find(f => f.endsWith('linuxdeploy-plugin-appimage.AppImage'))
  if (!plugin) throw new Error(`Tauri’s AppImage tool isn’t in ${cache}. Build the AppImage once.`)
  run(path.join(cache, plugin), ['--appimage-extract'], { cwd: dir })
  await rename(path.join(dir, 'squashfs-root'), path.join(dir, 'tool'))
  return path.join(dir, 'tool/appimagetool-prefix/usr/bin/mksquashfs')
}

async function packAppImage(file) {
  const whole = await readFile(file), dir = await mkdtemp(path.join(path.dirname(file), '.pack-'))
  try {
    const tool = await mksquashfs(dir), out = path.join(dir, 'files')
    run(path.resolve(file), ['--appimage-extract'], { cwd: dir })
    run(tool, [path.join(dir, 'squashfs-root'), out, '-comp', 'zstd', '-Xcompression-level', '22', '-b', '1M', '-root-owned', '-noappend', '-quiet', '-no-progress'])
    // What starts it comes first, and ends where its last section does.
    const start = Number(whole.readBigUInt64LE(40)) + whole.readUInt16LE(58) * whole.readUInt16LE(60)
    const next = path.join(dir, 'next')
    await writeFile(next, Buffer.concat([whole.subarray(0, start), await readFile(out)]), { mode: 0o755 })
    await rename(next, file)
  } finally { await rm(dir, { recursive: true, force: true }) }
}

export async function pack(file) {
  const how = { '.deb': packDeb, '.AppImage': packAppImage }[path.extname(file)]
  if (!how) return
  const size = async () => `${((await stat(file)).size / 1e6).toFixed(1)} MB`, before = await size()
  await how(file)
  console.log(`${path.basename(file)}: ${before} → ${await size()}`)
}

if (import.meta.main) for (const file of process.argv.slice(2)) await pack(file)
