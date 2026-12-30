import React, { forwardRef, type ReactNode } from 'react'
import { cx, reducedMotion } from './core'
import { Tooltip, type TooltipSide } from './Tooltip'

/**
 * Buttons. One base, a few variants:
 * - primary: the inverted colour (most contrast). One per view.
 * - accent: violet, for the one brand moment (Connect, Upgrade…). Use sparingly.
 * - secondary (default): outlined, raised a little.
 * - ghost: no box until hovered, for toolbars and low-stakes actions. `quiet` is the old name.
 * - danger: destructive; `danger` + `solid` for the confirm button of a destructive dialog.
 *
 * Feedback: the button sinks while pressed (spring back on release) and a ripple spreads from the pointer.
 * `loading` keeps the width, shows a spinner and sets aria-busy; the button stays focusable.
 */
export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'quiet' | 'danger' | undefined
export type ButtonSize = 's' | 'm' | 'l'

interface CommonProps {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Old name for size="s". */
  small?: boolean
  /** A filled danger button (confirming a delete). */
  solid?: boolean
  icon?: ReactNode
  iconRight?: ReactNode
  loading?: boolean
  /** Stretch to the container's width. */
  block?: boolean
}

const classes = ({ variant, size, small, solid, loading, block }: CommonProps, extra = '') => cx(
  'btn',
  variant === 'quiet' ? 'ghost' : variant,
  (small || size === 's') && 'small',
  size === 'l' && 'large',
  solid && 'solid',
  loading && 'loading',
  block && 'block',
  extra,
)

/** The ripple: a circle that grows from the pointer and fades. Pure decoration, so it's aria-hidden. */
export function ripple(e: React.PointerEvent<HTMLElement>) {
  if (e.button !== 0 || reducedMotion()) return
  const el = e.currentTarget
  const rect = el.getBoundingClientRect()
  const size = Math.hypot(rect.width, rect.height) * 2
  const dot = document.createElement('span')
  dot.className = 'ripple'
  dot.setAttribute('aria-hidden', 'true')
  dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - rect.left - size / 2}px;top:${e.clientY - rect.top - size / 2}px`
  el.appendChild(dot)
  dot.addEventListener('animationend', () => dot.remove(), { once: true })
}

/** Keyboard presses get the same sunk look as pointer ones (:active doesn't fire for Enter in every browser). */
const pressKeys = {
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => { if (e.key === ' ' || e.key === 'Enter') e.currentTarget.dataset.pressed = 'true' },
  onKeyUp: (e: React.KeyboardEvent<HTMLElement>) => { delete e.currentTarget.dataset.pressed },
  onBlur: (e: React.FocusEvent<HTMLElement>) => { delete e.currentTarget.dataset.pressed },
}

const hasContent = (c: ReactNode) => c !== undefined && c !== null && c !== false && c !== ''

const Spinner = () => <span className="spinner" aria-hidden="true" />

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & CommonProps

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, small, solid, icon, iconRight, loading, block, children, className = '', onPointerDown, onClick, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={classes({ variant, size, small, solid, loading, block }, className)}
      aria-busy={loading || undefined}
      {...pressKeys}
      {...rest}
      onPointerDown={e => { ripple(e); onPointerDown?.(e) }}
      onClick={e => { if (loading) { e.preventDefault(); return } onClick?.(e) }}>
      {loading ? <Spinner /> : icon}
      {hasContent(children) && <span className="btn-label">{children}</span>}
      {iconRight}
    </button>
  )
})

/** A link styled as a button (navigation, downloads). Same look and feedback. */
export const ButtonLink = forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement> & CommonProps>(function ButtonLink(
  { variant, size, small, solid, icon, iconRight, block, children, className = '', onPointerDown, ...rest }, ref) {
  return (
    <a ref={ref} className={classes({ variant, size, small, solid, block }, className)} {...rest}
      onPointerDown={e => { ripple(e); onPointerDown?.(e) }}>
      {icon}{hasContent(children) && <span className="btn-label">{children}</span>}{iconRight}
    </a>
  )
})

/**
 * Square icon-only button. `label` is required: it's the accessible name (for screen readers and agents)
 * and the tooltip, so sighted users get the same words.
 */
export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string; tooltip?: boolean; tooltipSide?: TooltipSide; /** Its keys, in the tooltip. */ shortcut?: string }>(function IconButton(
  { label, tooltip = true, tooltipSide, shortcut, className = '', variant = 'ghost', ...rest }, ref) {
  const button = <Button ref={ref} aria-label={label} variant={variant} className={cx('icon', className)} {...rest} />
  return tooltip ? <Tooltip content={label} side={tooltipSide} shortcut={shortcut} labelOnly>{button}</Tooltip> : button
})
