import type { ReactNode } from 'react'

export interface DropdownOption<T extends string = string> {
  value: T
  label: string
  description?: string
  icon?: ReactNode
  disabled?: boolean
  /** Options with the same group are listed together under its name. */
  group?: string
  /** Extra words that match in search (aliases, ids). */
  keywords?: string
  /** How many items carry this value (a table's filter), shown at the option's end. */
  count?: number
  /** A line above it: an option that does something else than choose (“New status…”). */
  divided?: boolean
  /** Small buttons at its end that do something else with it (edit it), without choosing it. They close the list, unless `keepOpen`. */
  actions?: { label: string; icon: ReactNode; run: () => void; keepOpen?: boolean }[]
}

type OptionInput<T extends string> = T | DropdownOption<T>

export interface BaseProps<T extends string> {
  options: readonly OptionInput<T>[]
  /** Accessible name when there's no visible <label> (Field gives one through `id`). */
  label?: string
  placeholder?: string
  /** Show a search box. 'auto' (default): when there are more than 7 options. */
  searchable?: boolean | 'auto'
  searchPlaceholder?: string
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  size?: 's' | 'm'
  /** 'field' (default) looks like an input; 'ghost' is borderless until hovered (inline property editors). */
  variant?: 'field' | 'ghost'
  className?: string
  id?: string
  name?: string
  emptyText?: string
  /** Shown at the start of the closed button. */
  icon?: ReactNode
  /** Words before the value on the closed button ("Status: Open"); the button shows just these when nothing is picked. */
  prefix?: string
  /** A row under the list that is always in view: it makes a new option. `typed` is what was searched for. */
  onAdd?: { label: string; run: (typed: string) => void }
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
}
interface SingleProps<T extends string> extends BaseProps<T> {
  multiple?: false
  value: T | null
  onChange: (value: T | null) => void
  /** Adds a first option that clears the value, with this label ("None", "Any status"). */
  allowEmpty?: string
}
interface MultiProps<T extends string> extends BaseProps<T> {
  multiple: true
  value: T[]
  onChange: (value: T[]) => void
  allowEmpty?: never
}
export type DropdownProps<T extends string> = SingleProps<T> | MultiProps<T>

export const EMPTY = '\u0000empty'
export const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
export const normalize = <T extends string>(o: OptionInput<T>): DropdownOption<T> => (typeof o === 'string' ? { value: o, label: o } : o)
