import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { handleLocal } from '../../packages/devflow-chrome-mcp/src/local/index.js'

/** The real helper, in place of the way to it through the background worker. A computer is a folder of its own. */
export function computer() {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'devflow-computer-')))
  return { home, use: () => { process.env.DEVFLOW_HOME = path.join(home, '.devflow') } }
}
export function helperHere() {
  const runtime = ((globalThis as { chrome?: { runtime?: object } }).chrome ??= {}).runtime ??= {}
  Object.assign(runtime, {
    sendMessage: async ({ request }: { request: { op: string } }) => {
      try { return { ok: true, result: await handleLocal(JSON.parse(JSON.stringify(request))) } } catch (e) { return { ok: true, failure: { message: (e as Error).message, code: 'failed' } } }
    },
  })
}
