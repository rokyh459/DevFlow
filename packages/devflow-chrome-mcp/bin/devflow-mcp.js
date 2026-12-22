#!/usr/bin/env node
/**
 * devflow-mcp: connect AI agents to the DevFlow Chrome extension over MCP.
 *
 *   devflow-mcp              the MCP server (stdio); what agents run
 *   devflow-mcp install      one-time setup: register with Chrome and Claude Code
 *   devflow-mcp status       is everything connected?
 *   devflow-mcp uninstall    undo install
 *
 * Chrome itself runs `devflow-mcp host chrome-extension://…/` (native messaging); you never need to.
 */
const [command, ...rest] = process.argv.slice(2)

if (command === 'host' || command?.startsWith('chrome-extension://')) {
  // Only the installed copy keeps itself up to date, never a checkout. In a process of its own: see update.js.
  const { home } = await import('../src/paths.js'), { resolve, join } = await import('node:path'), { fileURLToPath } = await import('node:url')
  const app = join(home(), 'app'), script = join(app, 'src', 'update.js')
  if (resolve(fileURLToPath(new URL('..', import.meta.url))) === resolve(app)) {
    const { spawnSync } = await import('node:child_process')
    spawnSync(process.execPath, [script, process.argv.slice(2).find(a => a.startsWith('chrome-extension://')) ?? ''], { stdio: 'ignore', timeout: 20_000, windowsHide: true })
  }
  const { runHost } = await import('../src/host.js')
  runHost({ agents: !rest.includes('--no-agents') })
} else if (command === 'install') {
  const { install } = await import('../src/install.js')
  await install(rest).catch(e => { console.error(e.message); process.exit(1) })
} else if (command === 'uninstall') {
  const { uninstall } = await import('../src/install.js')
  await uninstall()
} else if (command === 'status') {
  const { status } = await import('../src/install.js')
  await status()
} else if (command === '--version' || command === '-v') {
  const { VERSION } = await import('../src/version.js')
  console.log(VERSION)
} else if (command === '--help' || command === '-h' || command === 'help') {
  console.log(`devflow-mcp: connect AI agents to the DevFlow Chrome extension

  npx devflow-chrome-mcp install     one-time setup (Chrome + Claude Code)
  npx devflow-chrome-mcp status      check the connection
  npx devflow-chrome-mcp uninstall   remove it again
  devflow-mcp                        the MCP server itself (stdio), started by your agent`)
} else if (command === undefined || command === 'serve') {
  const { runServer } = await import('../src/server.js')
  runServer()
} else {
  console.error(`Unknown command: ${command}. Try --help.`)
  process.exit(1)
}
