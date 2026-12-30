import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import { alias } from '../lib/packages.mjs'

/** Writes contracts/openapi.json from the schemas the app itself uses. packages/backend/test/contract.test.ts says when it is behind. */
const vite = await createServer({ configFile: false, resolve: { alias }, server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
try {
  const { openapiFile } = await vite.ssrLoadModule('/packages/backend/src/api/openapi.ts')
  mkdirSync('contracts', { recursive: true })
  writeFileSync('contracts/openapi.json', openapiFile())
  console.log('contracts/openapi.json')
} finally { await vite.close() }
