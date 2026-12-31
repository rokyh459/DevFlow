import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react'
import type { Pull } from '@devflow/core/github/repo'

/** `compact`: the icon alone, for lists where most rows have one. */
export function ChecksMark({ checks, compact }: { checks: Pull['checks']; compact?: boolean }) {
  if (!checks) return null
  const [kind, Icon, text] = checks === 'passing' ? ['ok', CircleCheck, 'Checks pass'] as const : checks === 'failing' ? ['bad', CircleX, 'Checks fail'] as const : ['', LoaderCircle, 'Checks running'] as const
  return <span className={`checks ${kind}`}><Icon size={compact ? 14 : 13} aria-hidden="true" />{compact ? <span className="visually-hidden">{text}</span> : text}</span>
}
export const DiffCount = ({ additions, deletions }: { additions: number; deletions: number }) => <span className="gh-diff"><span className="add">+{additions.toLocaleString()}</span> <span className="del">−{deletions.toLocaleString()}</span></span>
