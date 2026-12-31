/**
 * The desktop app with the helper in it: `npm run desktop:build [-- options for tauri build]`. The helper and a Node.js
 * to run it go into build/helper/, which apps/desktop/src-tauri/tauri.helper.conf.json puts into the installers, so the app
 * needs nothing else on the computer. Linux only so far; elsewhere the app is built without it.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { packHelper } from './helper.mjs'
import { pack } from './pack.mjs'

// Node.js 24 (LTS), from nodejs.org. For a new version, take the sums from its SHASUMS256.txt.
const NODE = 'v24.24.0'
const SUMS = { 'linux-x64': 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17' }

const out = 'build/helper', platform = `${process.platform}-${process.arch}`, cache = 'node_modules/.cache/devflow-node'
const run = (command, args, options) => { const r = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options }); if (r.status !== 0) process.exit(r.status ?? 1) }

// Tauri's AppImage step ends in a vague error without it, minutes from now.
const bundles = process.argv.find((_, i, all) => /^(-b|--bundles)$/.test(all[i - 1]))
if (process.platform === 'linux' && (!bundles || /appimage/.test(bundles)) && spawnSync('patchelf', ['--version']).error) throw new Error('The AppImage needs patchelf: install it, or build the others with -- --bundles deb,rpm')

let config = []
if (SUMS[platform]) {
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await packHelper(`${out}/helper`)
  const name = `node-${NODE}-${platform}`, file = `${cache}/${name}.tar.xz`
  await mkdir(cache, { recursive: true })
  if (!existsSync(file)) {
    const res = await fetch(`https://nodejs.org/dist/${NODE}/${name}.tar.xz`)
    if (!res.ok) throw new Error(`nodejs.org answered ${res.status} for ${name}`)
    await writeFile(file, Buffer.from(await res.arrayBuffer()))
  }
  if (createHash('sha256').update(await readFile(file)).digest('hex') !== SUMS[platform]) { await rm(file); throw new Error(`${name} isn't the file it should be. Try again.`) }
  run('tar', ['-xf', file, '-C', cache, `${name}/bin/node`, `${name}/LICENSE`])
  await copyFile(`${cache}/${name}/bin/node`, `${out}/node`)
  // Only what a debugger reads goes: 18 MB.
  run('strip', ['--strip-all', `${out}/node`])
  run(`${out}/node`, ['--version'])
  await chmod(`${out}/node`, 0o755)
  await copyFile(`${cache}/${name}/LICENSE`, `${out}/node-LICENSE.txt`)
  config = ['--config', 'src-tauri/tauri.helper.conf.json']
} else console.log(`No helper in the app for ${platform} yet: its Databases pages will ask for the installer.`)
// linuxdeploy (for the AppImage) would strip what it packs: that breaks Node.js, and fails on newer systems' libraries.
const began = Date.now()
run('npx', ['tauri', 'build', ...config, ...process.argv.slice(2)], { cwd: 'apps/desktop', env: { ...process.env, NO_STRIP: 'true' } })
if (process.platform === 'linux') {
  const made = `${process.env.CARGO_TARGET_DIR ?? 'apps/desktop/src-tauri/target'}/release/bundle`
  for (const name of await readdir(made, { recursive: true })) {
    if (/\.(deb|AppImage)$/.test(name) && (await stat(`${made}/${name}`)).mtimeMs >= began) await pack(`${made}/${name}`)
  }
}
