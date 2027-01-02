import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from './version.js'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(packageRoot, 'skills', 'devflow')
/** Put there by install, so uninstall and updates never touch a skill someone wrote themselves. */
const MARK = '.installed-by-devflow'

/** The agents that read skills from a folder of their own. */
const AGENTS = [
  { id: 'claude', name: 'Claude Code', home: () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude') },
  { id: 'codex', name: 'Codex', home: () => process.env.CODEX_HOME || path.join(homedir(), '.codex') },
]
const skillDir = agent => path.join(agent.home(), 'skills', 'devflow')
const read = file => { try { return readFileSync(file, 'utf8') } catch { return null } }

/** Which build the skill is from: two builds of one version can have another text. */
function build() {
  const made = read(path.join(packageRoot, 'build.json'))
  return `${VERSION}${made ? ` ${JSON.parse(made).hash}` : ''}\n`
}

function copy(dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  // First, so a copy that stops halfway is still known as DevFlow's, and is made again the next time.
  writeFileSync(path.join(dir, MARK), '')
  cpSync(source, dir, { recursive: true })
  writeFileSync(path.join(dir, MARK), build())
}

/** Teach the agents on this computer DevFlow's doc format, roadmaps and handoffs. `done` is false where a skill of the person's own is. */
export function installSkills(ids) {
  return AGENTS.filter(a => ids.includes(a.id) && (a.id === 'claude' || existsSync(a.home()))).map(agent => {
    const dir = skillDir(agent), done = !existsSync(dir) || existsSync(path.join(dir, MARK))
    if (done) copy(dir)
    return { name: agent.name, dir, done }
  })
}

/** Bring what install put there up to this build. Gives the folders it changed. */
export function refreshSkills() {
  if (!existsSync(source)) return []
  const old = AGENTS.map(skillDir).filter(dir => ![null, build()].includes(read(path.join(dir, MARK))))
  old.forEach(copy)
  return old
}

/** Take away what install put there. */
export function removeSkills() {
  const ours = AGENTS.filter(a => existsSync(path.join(skillDir(a), MARK)))
  for (const agent of ours) rmSync(skillDir(agent), { recursive: true, force: true })
  return ours.map(a => a.name)
}
