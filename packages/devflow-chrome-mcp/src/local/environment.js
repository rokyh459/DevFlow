import { homedir } from 'node:os'
import path from 'node:path'

/** A browser may start this with a short PATH: where these programs usually are comes after it. */
export function environment() {
  const own = ['.local/bin', '.local/share/pnpm', 'Library/pnpm', '.bun/bin', '.yarn/bin'].map(at => path.join(homedir(), at))
  const more = [path.dirname(process.execPath), ...own, '/usr/local/bin', '/opt/homebrew/bin']
  const { DEVFLOW_HOME: _, ...env } = process.env, key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  return { ...env, [key]: [env[key], ...more].filter(Boolean).join(path.delimiter), FORCE_COLOR: '0', BROWSER: 'none' }
}
