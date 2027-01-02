import { createHash } from 'node:crypto'
import { cp, readdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { buildCodeMap } from './code-map.mjs'

const from = 'packages/devflow-chrome-mcp'

/**
 * The native helper as one folder that needs nothing else: its files, what reads a project's code (`map`), MongoDB's driver in one file (`vendor`), and a
 * hash of it all (build.json). The extension's build carries it, so an installed helper can bring itself up to date
 * (the helper's src/update.js), and so does the desktop app, which sets it up.
 */
export async function packHelper(to) {
  await buildCodeMap()
  for (const part of ['bin', 'src', 'map', 'lighthouse', 'skills', 'package.json']) await cp(`${from}/${part}`, `${to}/${part}`, { recursive: true })
  const { version } = JSON.parse(await readFile(`${from}/node_modules/mongodb/package.json`, 'utf8').catch(() => { throw new Error(`Run npm ci --prefix ${from} first: the build carries the helper.`) }))
  await build({
    stdin: { contents: "export { MongoClient, BSON } from 'mongodb'", resolveDir: from }, outfile: `${to}/vendor/mongodb/index.js`,
    bundle: true, minify: true, platform: 'node', format: 'cjs', target: 'node18', legalComments: 'inline', logLevel: 'error',
    external: ['kerberos', '@mongodb-js/zstd', '@aws-sdk/credential-providers', 'gcp-metadata', 'snappy', 'socks', 'mongodb-client-encryption', 'aws4'],
  })
  await writeFile(`${to}/vendor/mongodb/package.json`, `${JSON.stringify({ name: 'mongodb', version, main: 'index.js' }, null, 2)}\n`)
  const hash = createHash('sha256')
  for (const file of (await readdir(to, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`).sort()) hash.update(file.slice(to.length)).update(await readFile(file))
  await writeFile(`${to}/build.json`, `${JSON.stringify({ hash: hash.digest('hex').slice(0, 16) })}\n`)
}
