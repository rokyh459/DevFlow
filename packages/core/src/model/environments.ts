import { z } from 'zod'

/* Where a project runs: Development, Staging and Production until the person says otherwise. */
export const MOST_ENVS = 12
/** `removed`: taken away while Passwords was locked. Once it is open it goes for good, or comes back if a credential is in it. */
export const envSchema = z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1).max(40), removed: z.literal(true).optional() })
/** Those that are there, and as many that were removed. */
export const envList = z.array(envSchema).max(MOST_ENVS * 2).refine(list => list.filter(e => !e.removed).length <= MOST_ENVS, `At most ${MOST_ENVS} environments`)
export type Env = z.infer<typeof envSchema>
export const ENVS: readonly Env[] = [{ id: 'development', name: 'Development' }, { id: 'staging', name: 'Staging' }, { id: 'production', name: 'Production' }]
/** Marked, and said when something of it is copied. */
export const isProduction = (e: Env) => e.id === 'production' || /^(prod|live)/i.test(e.name)
export function environmentsOf(project: { environments?: Env[] }): readonly Env[] {
  const there = project.environments?.filter(e => !e.removed)
  return there?.length ? there : ENVS
}
