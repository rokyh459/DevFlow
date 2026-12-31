import type { ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { ago, useNow } from '../data/format'
import { backend } from '@devflow/backend'
import { syncNow } from '../workspace/syncNow'
import { Ghost } from '@devflow/ui'

/* The dark top of the phone's pages: one number that matters, what to do about it, and a drawing behind it. */

/** Work as a path over hills: a branch leaves it and joins again, and the flag is the milestone. The sun rises on the left and goes down on the right, the moon after it; both keep to the sides, clear of the words. */
function HeroArt() {
  useNow(600_000)
  const now = new Date(), hour = now.getHours() + now.getMinutes() / 60, day = hour >= 6 && hour < 19
  const along = day ? (hour - 6) / 13 : ((hour + 5) % 24) / 11, x = along < 0.5 ? 56 : 334, y = 106 - Math.sin(along * Math.PI) * 40
  return (
    <svg className="hero-art" viewBox="0 0 390 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {!day && <g className="hero-stars">{[[34, 40, 1.2], [78, 96, 0.9], [126, 28, 1], [182, 62, 0.8], [238, 22, 1.2], [292, 78, 0.9], [334, 34, 1.1], [364, 104, 0.8], [58, 142, 0.8], [318, 134, 1]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} />)}</g>}
      <g className="hero-light" data-night={!day || undefined}><circle cx={x} cy={y} r="36" /><circle cx={x} cy={y} r="23" /><circle cx={x} cy={y} r="12" /></g>
      <path className="hero-hill far" d="M0 214C40 190 74 176 112 190s62 22 100-6 74-42 112-20 48 22 66 14V300H0z" />
      <path className="hero-hill mid" d="M0 246c46-22 86-26 132-10s84 10 124-14 86-28 134 2v76H0z" />
      <g className="hero-path">
        <path d="M-6 262C50 238 92 236 138 246s84 2 118-20 52-28 72-30" />
        <path className="branch" d="M92 240c24-34 60-38 88-34s46 14 58 28" />
        {[[34, 249], [92, 240], [180, 206], [238, 234]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="4" />)}
        <path className="pole" d="M328 196v-28" /><path className="flag" d="M328 168l20 6.500-20 6.500z" />
        <circle className="here" cx="328" cy="196" r="5" />
      </g>
      <path className="hero-hill near" d="M0 280c60-24 120-18 180-6s140 10 210-14v40H0z" />
    </svg>
  )
}

/** `loading`: its words are painted as bars, in the same places. */
export function PhoneHero({ loading = false, label, value, rest, say, actions, children, onValue }: {
  loading?: boolean; label: ReactNode; value: ReactNode; /** The quieter end of the number. */ rest?: ReactNode; say?: ReactNode; actions?: ReactNode; children?: ReactNode; onValue?: () => void
}) {
  const number = <><b>{value}</b>{rest && <span>{rest}</span>}</>
  return (
    <section className="phone-hero" aria-label="At a glance">
      <HeroArt />
      <Ghost quiet on={loading}>
        <div className="hero-in">
          <div className="hero-label">{label}</div>
          {onValue ? <button type="button" className="hero-value" onClick={onValue}>{number}</button> : <p className="hero-value">{number}</p>}
          {say && <div className="hero-say">{say}</div>}
          {actions && <div className="hero-actions">{actions}</div>}
          {children}
        </div>
      </Ghost>
    </section>
  )
}

/** When this phone last had everything, and a tap to sync now. */
export function SyncPill() {
  const at = useLiveQuery(async () => (await backend.status())?.at ?? null, []), [busy, setBusy] = useState(false)
  useNow(30_000)
  const run = async () => { if (busy) return; setBusy(true); try { await syncNow() } finally { setBusy(false) } }
  const text = busy ? 'Syncing…' : at === undefined ? 'DevFlow' : at ? `Synced ${ago(at)}` : 'Getting your work…'
  return <button type="button" className="sync-pill" data-busy={busy || at === null || undefined} aria-label={`${text}. Sync now`} onClick={run}><RefreshCw size={14} aria-hidden="true" /><span aria-live="polite">{text}</span></button>
}
