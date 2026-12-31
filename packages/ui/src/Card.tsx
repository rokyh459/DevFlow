import React, { forwardRef, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cx } from './core'

/**
 * A card: everything about one thing, grouped so it makes sense on its own.
 * - default: the surface one step above the stage, with a thin edge.
 * - raised: lighter, with a shadow, for the most interactive card on a screen (a form, a timer).
 * - feature: inverted (dark on the light theme, violet on dark), for the one card to see first.
 * - sunk: a recessed pocket inside another card.
 * - outline: just the edge, for secondary groups.
 * To make the whole card a link, give CardHeader (or StatCard) an `href`: the title link stretches over the
 * card (buttons inside stay clickable above it) and the card lifts on hover. Keyboard and screen readers get
 * one link named by the title.
 */
export type CardVariant = 'default' | 'raised' | 'feature' | 'sunk' | 'outline'

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  variant?: CardVariant
  padding?: 'none' | 's' | 'm' | 'l'
  /** Lift on hover (set automatically when a title inside is a link). */
  interactive?: boolean
  as?: 'section' | 'article' | 'div' | 'li'
}

export const Card = forwardRef<HTMLElement, CardProps>(function Card(
  { variant = 'default', padding = 'm', interactive, as: Tag = 'section', className, children, ...rest }, ref) {
  return (
    <Tag ref={ref as React.Ref<HTMLDivElement & HTMLLIElement>} className={cx('card', `card-${variant}`, `pad-${padding}`, interactive && 'card-interactive', className)} {...rest}>
      {children}
    </Tag>
  )
})

/** Title row: an optional icon, the title and a one-line description, actions on the right. */
export function CardHeader({ title, description, icon, actions, href, level = 2 }: {
  title: ReactNode; description?: ReactNode; icon?: ReactNode; actions?: ReactNode; href?: string; level?: 2 | 3
}) {
  const H = `h${level}` as 'h2' | 'h3'
  return (
    <header className="card-head">
      {icon && <span className="key-icon card-icon" aria-hidden="true">{icon}</span>}
      <div className="card-titles">
        <H className="card-title">{href ? <a className="stretched" href={href}>{title}</a> : title}</H>
        {description && <p className="card-desc">{description}</p>}
      </div>
      {actions && <div className="card-actions">{actions}</div>}
    </header>
  )
}

export const CardBody = ({ children, className }: { children: ReactNode; className?: string }) =>
  <div className={cx('card-body', className)}>{children}</div>

export const CardFooter = ({ children, className }: { children: ReactNode; className?: string }) =>
  <footer className={cx('card-foot', className)}>{children}</footer>

/**
 * A number with its label and context: the change since last period, an optional sparkline or meter.
 * The number is the biggest thing on the card; the change says whether that's good.
 */
export function StatCard({ label, value, unit, change, good = 'up', hint, children, variant, href, onClick }: {
  label: ReactNode
  value: ReactNode
  unit?: ReactNode
  /** Percent change: +12 or -4. */
  change?: number
  /** Which direction is good news. */
  good?: 'up' | 'down'
  hint?: ReactNode
  children?: ReactNode
  variant?: CardVariant
  href?: string
  /** Shows what is behind the number. */
  onClick?: () => void
}) {
  const direction = change === undefined || change === 0 ? null : change > 0 ? 'up' : 'down'
  const tone = !direction ? '' : direction === good ? 'good' : 'bad'
  return (
    <Card variant={variant} className="stat-card">
      <span className="stat-label">{href ? <a className="stretched" href={href}>{label}</a> : onClick ? <button type="button" className="stretched" onClick={onClick}>{label}</button> : label}</span>
      <span className="stat-value">{value}{unit && <span className="stat-unit">{unit}</span>}</span>
      {children && <div className="stat-visual">{children}</div>}
      {(direction || hint) && (
        <span className="stat-foot">
          {direction && (
            <span className={cx('stat-change', tone)}>
              {direction === 'up' ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
              <span className="visually-hidden">{direction === 'up' ? 'Up' : 'Down'} </span>{Math.abs(change!)}%
            </span>
          )}
          {hint && <span className="stat-hint">{hint}</span>}
        </span>
      )}
    </Card>
  )
}
