import React, { useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Art, type ArtName } from './Art'
import { useGhosted } from './Ghost'

/*
 * DevFlow's design system. Every screen builds from these; see the Sandbox page (#/sandbox) for each
 * one in every state. Tokens live in tokens.css, styles in ui.css.
 */
export { Art, type ArtName } from './Art'
export { cx, InRow, Portal, PortalProvider, usePresence } from './core'
export { Button, ButtonLink, IconButton, type ButtonProps, type ButtonVariant } from './Button'
export { Tooltip, AutoTooltips, type TooltipSide } from './Tooltip'
export { Modal, Dialog, type ModalProps } from './Modal'
export { Windows } from './Windows'
export { WindowForm, WindowPanel, useWindow } from './windows/form'
export { openWindow, refreshWindow, closeWindow, useWindows, restoreWindows, windowKind } from './windows/store'
export { Dropdown, Select } from './Dropdown'
export { Highlight } from './dropdown/Highlight'
export { type DropdownOption, type DropdownProps } from './dropdown/types'
export { Menu, type MenuEntry, type MenuItem } from './Menu'
export { Calendar, DateField, RangeCalendar } from './Calendar'
export { Wheel } from './Wheel'
export { TimeField, parseTime, timeText } from './TimeField'
export { ColorPicker } from './ColorPicker'
export { TabNav, type TabItem } from './TabNav'
export { SlideRows } from './SlideRows'
export { Ghost, readSeen, useGhosted, writeSeen } from './Ghost'
export { Popover } from './Popover'
export { Fold, FoldToggle, useFolded } from './Fold'
export { PanelIcon } from './PanelIcon'
export { useTicks, TickRow } from './ticks'
export { DataTable, type TableColumn, type TableFilter } from './DataTable'
export { Paged, Pager } from './table/Pager'
export { SelectionDock } from './table/selection'
export { TableBar, type DataTableProps, type CardTone, type TableCustomView, type BulkAction } from './table/types'
export * from './table-model'
export { Card, CardHeader, CardBody, CardFooter, StatCard, type CardVariant } from './Card'
export { ScrollArea, useScrollShadows } from './ScrollArea'
export { SideScroll, type SideView } from './SideScroll'
export {
  Field, Input, TextField, PasswordField, SearchField, NumberField, TextArea,
  Checkbox, CheckboxGroup, RadioGroup, Switch, Slider, FileField, TagInput, ColorField, Segmented, type ChoiceOption,
} from './fields'

export type Tone = 'red' | 'amber' | 'green' | 'blue' | 'violet' | 'accent' | undefined
export const Pill = ({ tone, children, outline, title }: { tone?: Tone; children: ReactNode; outline?: boolean; title?: string }) =>
  <span className={['pill', tone, outline && 'outline'].filter(Boolean).join(' ')} title={title}>{children}</span>

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>

export function Avatar({ login, url, size, name }: { login: string | null; url?: string | null; size?: 'l'; /** For someone without a GitHub login. */ name?: string }) {
  const [failed, setFailed] = useState(false), ghosted = useGhosted()
  const src = ghosted ? null : url ?? (login && /^[a-z\d-]{1,39}$/i.test(login) && !failed ? `https://github.com/${login}.png?size=56` : null)
  return (
    <span className={`avatar ${size ?? ''}`} title={login ? `@${login}` : name ?? 'You'}>
      {/* Initials always render underneath, so a slow or blocked image never leaves an empty circle. */}
      <span className="avatar-initials" aria-hidden="true">{(login ?? name?.split(/\s+/).map(w => w[0]).join('') ?? 'Me').slice(0, 2).toUpperCase()}</span>
      {src && !failed && <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
    </span>
  )
}

export const AiBadge = ({ title = 'Done by an AI agent' }: { title?: string }) => <span className="ai-badge" title={title}>AI</span>

export function TaskCheck({ status, onToggle, title, color }: { status: string; /** A status of the person’s own has its own colour. */ color?: string; onToggle: () => void; title: string }) {
  const done = status === 'Done'
  return (
    <button type="button" className="check" role="checkbox" aria-checked={done} data-status={status} style={color ? { '--status': color } as React.CSSProperties : undefined}
      aria-label={done ? `Mark “${title}” not done` : `Mark “${title}” done`} onClick={e => { e.stopPropagation(); onToggle() }}>
      {done && <Check size={11} strokeWidth={3} />}
    </button>
  )
}

export function EmptyState({ art, title, children, actions, compact }: { art: ArtName; compact?: boolean; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={compact ? 'empty compact' : 'empty'}>
      <Art name={art} />
      <div className="empty-text">
        <h3>{title}</h3>
        {children && <p>{children}</p>}
        {actions && <div className="empty-actions">{actions}</div>}
      </div>
    </div>
  )
}

