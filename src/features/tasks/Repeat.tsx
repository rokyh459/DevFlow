import React from 'react'
import { repeatText } from '../../core/model/repeat'
import type { Repeat } from '../../core/model/schemas'
import { Select } from '../../ui'

const RULES: Repeat[] = [{ every: 1, unit: 'day' }, { every: 1, unit: 'week' }, { every: 2, unit: 'week' }, { every: 1, unit: 'month' }, { every: 3, unit: 'month' }, { every: 1, unit: 'year' }]
const keyOf = (r: Repeat) => `${r.every} ${r.unit}`

/** How often a task comes back once it is finished. */
export function RepeatSelect({ value, onChange }: { value: Repeat | null | undefined; onChange: (r: Repeat | null) => void }) {
  const rules = value && !RULES.some(r => keyOf(r) === keyOf(value)) ? [...RULES, value] : RULES
  return <Select label="Repeats" value={value ? keyOf(value) : null} allowEmpty="Never" options={rules.map(r => ({ value: keyOf(r), label: repeatText(r) }))}
    onChange={v => { const r = rules.find(x => keyOf(x) === v); onChange(r ? { every: r.every, unit: r.unit } : null) }} />
}
