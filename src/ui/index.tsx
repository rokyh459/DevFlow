import React, { useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

/*
 * DevFlow's design system. Every screen builds from these; see the Sandbox page (#/sandbox) for each
 * one in every state. Tokens live in tokens.css, styles in ui.css.
 */
export { cx, Portal, PortalProvider, usePresence } from './core'
export { Button, ButtonLink, IconButton, type ButtonProps, type ButtonVariant } from './Button'
export { Tooltip, type TooltipSide } from './Tooltip'
export { Modal, Dialog, ConfirmModal, type ModalProps } from './Modal'
export { Dropdown, Select, type DropdownOption, type DropdownProps } from './Dropdown'
export { Menu, type MenuItem } from './Menu'
export { Popover } from './Popover'
export { DataTable, type DataTableProps, type BulkAction } from './DataTable'
export * from './table-model'
export { Card, CardHeader, CardBody, CardFooter, StatCard, type CardVariant } from './Card'
export { ScrollArea, useScrollShadows } from './ScrollArea'
export {
  Field, Input, TextField, PasswordField, SearchField, NumberField, DateField, TextArea,
  Checkbox, CheckboxGroup, RadioGroup, Switch, Slider, FileField, TagInput, ColorField, Segmented, type ChoiceOption,
} from './fields'

export type Tone = 'red' | 'amber' | 'green' | 'blue' | 'violet' | 'accent' | undefined
export const Pill = ({ tone, children, outline, title }: { tone?: Tone; children: ReactNode; outline?: boolean; title?: string }) =>
  <span className={['pill', tone, outline && 'outline'].filter(Boolean).join(' ')} title={title}>{children}</span>

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>

export function Avatar({ login, url, size }: { login: string | null; url?: string | null; size?: 'l' }) {
  const [failed, setFailed] = useState(false)
  const src = url ?? (login && !failed ? `https://github.com/${login}.png?size=56` : null)
  return (
    <span className={`avatar ${size ?? ''}`} title={login ? `@${login}` : 'You'}>
      {/* Initials always render underneath, so a slow or blocked image never leaves an empty circle. */}
      <span className="avatar-initials" aria-hidden="true">{(login ?? 'Me').slice(0, 2).toUpperCase()}</span>
      {src && !failed && <img src={src} alt="" onError={() => setFailed(true)} />}
    </span>
  )
}

export const AiBadge = ({ title = 'Done by an AI agent' }: { title?: string }) => <span className="ai-badge" title={title}>AI</span>

export function TaskCheck({ status, onToggle, title }: { status: string; onToggle: () => void; title: string }) {
  const done = status === 'Done'
  return (
    <button type="button" className="check" role="checkbox" aria-checked={done} data-status={status}
      aria-label={done ? `Mark “${title}” not done` : `Mark “${title}” done`} onClick={e => { e.stopPropagation(); onToggle() }}>
      {done && <Check size={11} strokeWidth={3} />}
    </button>
  )
}

export function EmptyState({ icon, title, children, actions }: { icon: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  )
}

export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <div className="rows" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height: '1.25rem', margin: '0.5rem 0.75rem', width: `${70 - i * 9}%` }} />)}
  </div>
)

