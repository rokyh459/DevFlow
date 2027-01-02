/** How hard a password is to guess, 0 to 4, against lists of what people use. Its lists are big: loaded when first asked for. */
export interface Strength { score: 0 | 1 | 2 | 3 | 4; /** What makes it weak, in a few words. */ advice: string | null }
export const STRENGTH = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'] as const

const load = () => Promise.all([import('@zxcvbn-ts/core'), import('@zxcvbn-ts/language-common'), import('@zxcvbn-ts/language-en')]).then(([core, common, en]) =>
  new core.ZxcvbnFactory({ dictionary: { ...common.dictionary, ...en.dictionary }, graphs: common.adjacencyGraphs, translations: en.translations, maxLength: 128 }))
let made: ReturnType<typeof load> | null = null

/** `known`: words that are easy to guess for this one, such as its site or the person's name. */
export async function strengthOf(password: string, known: string[] = []): Promise<Strength> {
  made ??= load()
  made.catch(() => { made = null })
  const { score, feedback } = (await made).check(password, known.filter(Boolean))
  return { score, advice: feedback.warning || feedback.suggestions[0] || null }
}

export const LEAST_LENGTH = 12
/** Null when it will do as the master password. GitHub keeps every encrypted copy, so it has to hold for years. */
export async function masterProblem(password: string, known: string[] = []): Promise<string | null> {
  if ([...password].length < LEAST_LENGTH) return `Use at least ${LEAST_LENGTH} characters.`
  const { score, advice } = await strengthOf(password, ['devflow', ...known])
  return score >= 4 ? null : `Too easy to guess. ${advice ?? 'Four or five words that don’t belong together are strong and easy to remember.'}`
}
