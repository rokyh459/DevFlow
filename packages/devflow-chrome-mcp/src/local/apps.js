import { spawn } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Opens a folder in a program of the person's: one of these, found on this computer, never one that DevFlow names. The
 * folder is given as an argument and as where the program starts, never as part of a command line.
 */
const EDITORS = [
  { id: 'code', name: 'VS Code', mac: 'Visual Studio Code' }, { id: 'cursor', name: 'Cursor', mac: 'Cursor' }, { id: 'windsurf', name: 'Windsurf', mac: 'Windsurf' },
  { id: 'zed', name: 'Zed', mac: 'Zed', also: ['zeditor'] }, { id: 'codium', name: 'VSCodium', mac: 'VSCodium' }, { id: 'subl', name: 'Sublime Text', mac: 'Sublime Text' },
  { id: 'idea', name: 'IntelliJ IDEA', mac: 'IntelliJ IDEA' }, { id: 'webstorm', name: 'WebStorm', mac: 'WebStorm' }, { id: 'phpstorm', name: 'PhpStorm', mac: 'PhpStorm' }, { id: 'pycharm', name: 'PyCharm', mac: 'PyCharm' },
].map(a => ({ args: at => [at], ...a }))
const TERMINALS = [
  { id: 'ghostty', name: 'Ghostty', mac: 'Ghostty', args: at => [`--working-directory=${at}`] }, { id: 'kitty', name: 'Kitty', mac: 'kitty', args: at => ['--directory', at] },
  { id: 'alacritty', name: 'Alacritty', mac: 'Alacritty', args: at => ['--working-directory', at] }, { id: 'wezterm', name: 'WezTerm', mac: 'WezTerm', args: at => ['start', '--cwd', at] },
  { id: 'foot', name: 'Foot', args: at => [`--working-directory=${at}`] }, { id: 'konsole', name: 'Konsole', args: at => ['--workdir', at] },
  { id: 'gnome-terminal', name: 'Terminal', args: at => [`--working-directory=${at}`] }, { id: 'ptyxis', name: 'Terminal', args: at => ['--new-window', '-d', at] },
  { id: 'xfce4-terminal', name: 'Terminal', args: at => [`--working-directory=${at}`] }, { id: 'xterm', name: 'XTerm', args: () => [] },
  { id: 'wt', name: 'Windows Terminal', args: at => ['-d', at] }, { id: 'iterm', name: 'iTerm', mac: 'iTerm', args: () => [] }, { id: 'terminal', name: 'Terminal', mac: 'Terminal', system: true, args: () => [] },
]

/** Where a program is, on the PATH or where programs usually are: Chrome may have been started with a short PATH. */
function find(name) {
  const windows = process.platform === 'win32'
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), ...(windows ? [] : ['/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', '/snap/bin', path.join(process.env.HOME ?? '/', '.local/bin')])]
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue
    for (const end of windows ? ['.exe', '.cmd'] : ['']) {
      const at = path.join(dir, name + end)
      try { if (statSync(at).isFile()) return at } catch { /* not here */ }
    }
  }
  return null
}
function locate(app) {
  if (process.platform === 'darwin') {
    if (!app.mac) return null
    const at = [`/Applications/${app.mac}.app`, path.join(process.env.HOME ?? '/', `Applications/${app.mac}.app`), `/System/Applications/Utilities/${app.mac}.app`].find(existsSync)
    return at ? { command: '/usr/bin/open', args: folder => ['-a', at, folder] } : null
  }
  for (const name of [app.id, ...(app.also ?? [])]) { const at = find(name); if (at) return { command: at, args: app.args } }
  return null
}

const names = list => list.filter(locate).map(({ id, name }) => ({ id, name }))
export const apps = () => ({ editors: names(EDITORS), terminals: names(TERMINALS) })

/** A file of the folder, for an editor to show. Never one that a link leads out of it to. */
function inside(folder, file) {
  if (file === undefined) return folder
  const at = typeof file === 'string' && path.resolve(folder, file)
  try { if (at && statSync(at).isFile() && !path.relative(realpathSync(folder), realpathSync(at)).startsWith('..') && !path.isAbsolute(path.relative(realpathSync(folder), realpathSync(at)))) return at } catch { /* gone */ }
  throw new Error('That file isn’t in the folder any more.')
}

export async function open(folder, { kind, app, file }) {
  const list = kind === 'editor' ? EDITORS : kind === 'terminal' ? TERMINALS : null
  if (!list) throw new Error('Choose an editor or a terminal.')
  const chosen = app ? list.find(a => a.id === app) : list.find(locate), at = chosen && locate(chosen)
  if (!at) throw new Error(kind === 'editor' ? 'DevFlow found no code editor it knows on this computer.' : 'DevFlow found no terminal it knows on this computer.')
  // The folder with it: most editors then show the file in the project's own window.
  const what = kind === 'editor' && file !== undefined ? [folder, inside(folder, file)] : [folder]
  // Editors for Windows start through a .cmd, which only a shell runs: that would read the folder's name as part of a command.
  if (/\.cmd$/i.test(at.command) && /["%&|<>^!]/.test(what.join(''))) throw new Error('This folder’s name has characters Windows can’t pass on safely.')
  await new Promise((resolve, reject) => {
    const cmd = /\.cmd$/i.test(at.command)
    const child = cmd ? spawn(`"${at.command}" ${what.map(w => `"${w}"`).join(' ')}`, { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true, shell: true })
      : spawn(at.command, what.length > 1 && process.platform === 'darwin' ? [...at.args(folder), what[1]] : what.length > 1 ? what : at.args(folder), { cwd: folder, detached: true, stdio: 'ignore' })
    child.once('error', e => reject(new Error(`${chosen.name} didn’t start: ${e.message}`)))
    child.once('spawn', () => { child.unref(); resolve() })
  })
  return { app: chosen.id, name: chosen.name }
}
