import { useRef } from 'react'
import type { MoneyCategory } from '@devflow/core/model/schemas'
import { Dropdown } from '@devflow/ui'
import type { MoneyData } from './data'
import { addCategory } from './forms'
import { categoryOptions } from './shared'

interface Props {
  data: MoneyData; kind: MoneyCategory['kind']; value: string | null; onChange: (id: string | null) => void
  label?: string; placeholder?: string; /** Without it one has to be chosen. */ allowEmpty?: string; id?: string
}
/** Chooses a category, or makes the one that is missing. */
export function CategoryField({ data, kind, onChange, label = 'Category', ...rest }: Props) {
  // What is around it may have changed while the new one was filled in.
  const now = useRef({ kind, onChange })
  now.current = { kind, onChange }
  const add = (typed: string) => addCategory(kind, typed, id => { if (now.current.kind === kind) now.current.onChange(id) })
  return <Dropdown {...rest} label={label} options={categoryOptions(data.categories, kind)} onChange={onChange} onAdd={{ label: 'New category…', run: add }} />
}
