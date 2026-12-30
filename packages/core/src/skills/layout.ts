import YAML from 'yaml'

/*
 * How a skill lies in a project, the same as the `copy-skill` script of a skills repo makes it:
 *
 *   docs/ai/skills/<skill>/           the real copy, all of the skill's folder
 *   docs/ai/skills/UPSTREAM.md        where each copy came from: repo, commit, date
 *   docs/ai/skills/index.md           the project's skills
 *   .claude/skills/<skill>/SKILL.md   } pointers to the copy, the same bytes, for Claude Code and for Codex and others
 *   .agents/skills/<skill>/SKILL.md   }
 *   AGENTS.md                         a row in its table of skills
 *
 * Only texts in and texts out. A pull request and the MCP server's writing on this computer both come from here.
 */

export const DOCS = 'docs/ai/skills'
export const HOMES = ['.claude/skills', '.agents/skills']
export const UPSTREAM = `${DOCS}/UPSTREAM.md`
export const INDEX = `${DOCS}/index.md`
export const AGENTS = 'AGENTS.md'
export const pointerPaths = (skill: string) => HOMES.map(home => `${home}/${skill}/SKILL.md`)

/** A skill's name is a folder's name in every project it goes to. */
export const SKILL_NAME = /^[A-Za-z0-9][\w.-]{0,63}$/

const FRONT = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

export interface SkillHead { name: string; description: string; /** The description's lines as they are written. */ block: string | null }
export function readHead(text: string): SkillHead | null {
  const raw = FRONT.exec(text)?.[1].replace(/\r\n/g, '\n')
  if (raw === undefined) return null
  // Many a description has a “: ” in it, which YAML refuses and every agent reads all the same.
  const line = (key: string) => new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(raw)?.[1].trim() ?? ''
  let yaml: Record<string, unknown> = {}
  try { yaml = YAML.parse(raw) ?? {} } catch { /* read line by line */ }
  const value = (key: string) => (typeof yaml?.[key] === 'string' || typeof yaml?.[key] === 'number' ? String(yaml[key]).trim() : line(key))
  const block = /^description:.*(?:\n(?!\w+:).*)*/m.exec(raw)?.[0].trimEnd() ?? null
  return { name: value('name'), description: value('description'), block }
}

/** From “Use when …” on, or all of it, on one line: what a table of skills says. */
export const useWhen = (description: string) =>
  (/\bUse (?:when|whenever)\b[\s\S]*/.exec(description)?.[0] ?? description).split(/\s+/).filter(Boolean).join(' ').replace(/\|/g, '\\|')

export function pointer(skill: string, head: SkillHead) {
  return `---\nname: ${skill}\n${head.block}\n---\n\n@${DOCS}/${skill}/SKILL.md\n\nThis skill's folder is \`${DOCS}/${skill}/\` (from the project root): every file it names is there.\n`
}

/* ── The tables ── */

export interface UpstreamRow { from: string; commit: string; copied: string }

const UPSTREAM_INTRO = `# Upstream

The skills below are copies from skills repos. The real copy of each is \`${DOCS}/<skill>/\`;
\`.claude/skills/<skill>/SKILL.md\` and \`.agents/skills/<skill>/SKILL.md\` are pointers to it. Don't change a
copy here: change the skill in the repo it came from, then update the copy (DevFlow's \`skill_project\` tool, or its
Skills page). An update refuses to overwrite a copy edited here.

`
const INDEX_INTRO = `# Skills

Run books an agent loads on demand. Each is one folder here; \`.claude/skills/<name>/SKILL.md\` (Claude Code)
and \`.agents/skills/<name>/SKILL.md\` (Codex and other Agent Skills readers) are \`@\` pointers to it, never
copies. Where the copied ones came from: [UPSTREAM.md](UPSTREAM.md).

`
const AGENTS_INTRO = `Claude Code loads them from \`.claude/skills/\`, Codex from \`.agents/skills/\`; each \`SKILL.md\` there is a
pointer into \`${DOCS}/\`. **When a task matches a row, load the skill before starting.**

`
const UPSTREAM_HEAD = '| Skill | From | Commit | Copied |\n|---|---|---|---|\n'
const SKILLS_HEAD = '| Skill | Use when |\n|---|---|\n'

export function readUpstream(text: string | null): Record<string, UpstreamRow> {
  const rows: Record<string, UpstreamRow> = {}
  for (const m of (text ?? '').matchAll(/^\| ([\w.-]+) \| (.*?) \| `([0-9a-f]{40})` \| (\S+) \|\r?$/gm)) rows[m[1]] = { from: m[2], commit: m[3], copied: m[4] }
  return rows
}
function writeUpstream(text: string | null, rows: Record<string, UpstreamRow>) {
  const now = (text ?? UPSTREAM_INTRO).replace(/\r\n/g, '\n')
  const table = UPSTREAM_HEAD + Object.keys(rows).sort().map(s => `| ${s} | ${rows[s].from} | \`${rows[s].commit}\` | ${rows[s].copied} |\n`).join('')
  const at = /^\| Skill \| From \| Commit \| Copied \|\n\|---\|---\|---\|---\|\n?(?:\|.*(?:\n|$))*/m
  return at.test(now) ? now.replace(at, () => table) : `${now.replace(/\n+$/, '')}\n\n${table}`
}

const TABLE = /^\| Skill \| Use when \|\n\|[ :-]+\|[ :-]+\|(?:\n\|.*)*(?:\n|$)/m
/** Adds, replaces or (null) takes out a skill's row of a “Skill | Use when” table, and leaves the rest of the text alone. */
function setRow(text: string, skill: string, row: string | null, intro: string) {
  const now = text.replace(/\r\n/g, '\n'), table = TABLE.exec(now)
  if (!table) return row ? `${now.replace(/\n+$/, '')}${now.trim() ? '\n\n' : ''}${intro}${SKILLS_HEAD}${row}\n` : now
  const lines = table[0].replace(/\n$/, '').split('\n')
  const mine = new RegExp(`^\\| \\[?\`?${skill.replace(/[.\\-]/g, '\\$&')}\`?\\]?(?:\\([^)]*\\))? \\|`)
  const at = lines.findIndex((l, i) => i > 1 && mine.test(l))
  if (at >= 0) lines.splice(at, 1, ...(row ? [row] : []))
  else if (row) lines.push(row)
  return `${now.slice(0, table.index)}${lines.join('\n')}\n${now.slice(table.index + table[0].length)}`
}

/* ── A project and what is done to it ── */

/** What has to be known of a project: the texts that are changed (null: not there), and git's ids of the rest. */
export interface ProjectState {
  upstream: string | null
  index: string | null
  agents: string | null
  /** The files of each folder in docs/ai/skills, by their path in it. */
  copies: Record<string, Record<string, string>>
  /** The pointers that are there, by path. */
  pointers: Record<string, string>
}
export interface SourceFile { path: string; sha: string; mode: string; size: number }
/** A skill as it goes into a project, from one commit of its repo. */
export interface Source { name: string; repo: string; commit: string; head: SkillHead; files: SourceFile[] }

/** One file to write: a text, or a file of a skills repo by its git id. */
export type Write = { path: string; text: string } | { path: string; from: { repo: string; sha: string }; mode: string; size: number }
export interface Change { writes: Write[]; deletes: string[] }

const webRepo = (repo: string) => `https://github.com/${repo}`

/** Puts these skills in, or in place of the copies there are. Whether that may be done is checked before (copies.ts). */
export function put(state: ProjectState, sources: Source[], today: string): Change {
  const rows = readUpstream(state.upstream), writes: Write[] = [], deletes: string[] = []
  let index = state.index ?? INDEX_INTRO, agents = state.agents
  for (const s of sources) {
    const when = useWhen(s.head.description), had = state.copies[s.name] ?? {}, now = new Set(s.files.map(f => f.path))
    rows[s.name] = { from: webRepo(s.repo), commit: s.commit, copied: today }
    for (const f of s.files) if (had[f.path] !== f.sha) writes.push({ path: `${DOCS}/${s.name}/${f.path}`, from: { repo: s.repo, sha: f.sha }, mode: f.mode, size: f.size })
    for (const path of Object.keys(had)) if (!now.has(path)) deletes.push(`${DOCS}/${s.name}/${path}`)
    for (const path of pointerPaths(s.name)) writes.push({ path, text: pointer(s.name, s.head) })
    index = setRow(index, s.name, `| [\`${s.name}\`](${s.name}/SKILL.md) | ${when} |`, '')
    if (agents !== null) agents = setRow(agents, s.name, `| [\`${s.name}\`](${DOCS}/${s.name}/SKILL.md) | ${when} |`, `## Skills\n\n${AGENTS_INTRO}`)
  }
  return { writes: [...writes, ...texts(state, writeUpstream(state.upstream, rows), index, agents)], deletes }
}

export function take(state: ProjectState, skills: string[]): Change {
  const rows = readUpstream(state.upstream), deletes: string[] = []
  let { index, agents } = state
  for (const skill of skills) {
    delete rows[skill]
    deletes.push(...Object.keys(state.copies[skill] ?? {}).map(p => `${DOCS}/${skill}/${p}`), ...pointerPaths(skill).filter(p => p in state.pointers))
    if (index !== null) index = setRow(index, skill, null, '')
    if (agents !== null) agents = setRow(agents, skill, null, '')
  }
  return { writes: texts(state, writeUpstream(state.upstream, rows), index, agents), deletes }
}

const texts = (state: ProjectState, upstream: string, index: string | null, agents: string | null): Write[] =>
  ([[UPSTREAM, upstream, state.upstream], [INDEX, index, state.index], [AGENTS, agents, state.agents]] as const)
    .flatMap(([path, text, was]) => (text === null || text === was ? [] : [{ path, text }]))
