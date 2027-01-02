import { useEffect, useState } from 'react'
import { STRENGTH, strengthOf, type Strength as Score } from '@devflow/core/secrets/strength'
import { PasswordField, TextArea } from '@devflow/ui'
import type { InputProps } from '@devflow/ui/fields/text'

/** Other password managers in the browser leave these alone, and don't offer to keep what is in them. */
export const NOT_OURS = { autoComplete: 'off', 'data-1p-ignore': true, 'data-lpignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' } as const

export const SecretInput = (props: Omit<InputProps, 'type'>) => <PasswordField {...NOT_OURS} className="pw-mono" {...props} />
export const SecretArea = (props: React.ComponentProps<typeof TextArea>) => <TextArea data-secret spellCheck={false} className="pw-mono" rows={4} {...NOT_OURS} {...props} />

const WAIT_MS = 150
/** How hard it is to guess, as four bars and a word. Below `least` characters, how many are still to come. */
export function Strength({ value, known = [], least = 0 }: { value: string; known?: string[]; least?: number }) {
  const [score, setScore] = useState<Score | null>(null), words = known.join('\n')
  useEffect(() => {
    if (!value) return setScore(null)
    let live = true
    const timer = setTimeout(() => void strengthOf(value, words.split('\n')).then(s => { if (live) setScore(s) }, () => {}), WAIT_MS)
    return () => { live = false; clearTimeout(timer) }
  }, [value, words])
  const short = least - value.length, more = `${short} more character${short === 1 ? '' : 's'}`
  return (
    <p className="pw-strength" data-score={value ? score?.score : undefined} data-short={short > 0 || undefined} role="status">
      <span aria-hidden="true">{[1, 2, 3, 4].map(n => <i key={n} data-on={(!!value && !!score && Math.max(1, score.score) >= n) || undefined} />)}</span>
      {short > 0 ? value ? more : `${least} characters or more` : value && score ? STRENGTH[score.score] : ' '}
    </p>
  )
}
