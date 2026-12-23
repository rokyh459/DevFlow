import { z } from 'zod'
import { getKV } from '../../database/db'
import { settingsFile } from '../storage/settingsFile'
import { REPO_NAME } from '../model/schemas'

/** The skills repos the person connected. In kv, and in the backup as skills.json. */
export const SKILLS_KEY = 'skills:repos'
export const SKILLS_PATH = 'skills.json'

const repoSchema = z.object({
  fullName: z.string().regex(REPO_NAME),
  /** null: the repo's default branch. */
  branch: z.string().min(1).nullable().default(null),
  /** Off rather than gone once disconnected: the backup merges setting by setting, and one that is missing says nothing. */
  connected: z.boolean().default(true),
})
export type SkillsRepo = z.infer<typeof repoSchema>
export interface SkillsPrefs { repos: Record<string, SkillsRepo> }

/** One that can't be read is left out, never the others with it. */
export const readSkillsPrefs = (raw: unknown): SkillsPrefs => {
  const repos = (raw as { repos?: unknown } | null)?.repos
  return {
    repos: Object.fromEntries(Object.entries(repos && typeof repos === 'object' ? repos : {}).flatMap(([key, value]) => {
      const r = repoSchema.safeParse(value)
      return r.success && r.data.fullName.toLowerCase() === key ? [[key, r.data]] : []
    })),
  }
}
export const getSkillsPrefs = async () => readSkillsPrefs(await getKV<unknown>(SKILLS_KEY, {}))
/** The connected ones, by name. */
export const connectedRepos = async (): Promise<SkillsRepo[]> =>
  Object.values((await getSkillsPrefs()).repos).filter(r => r.connected).sort((a, b) => a.fullName.localeCompare(b.fullName))

export const { file: skillsFile, take: takeSkills } = settingsFile(SKILLS_KEY, readSkillsPrefs)
