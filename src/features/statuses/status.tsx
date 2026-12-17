import React, { useMemo, useSyncExternalStore } from 'react'
import { liveQuery } from 'dexie'
import { Ban, Circle, CircleCheck, CircleDashed, CirclePause, CirclePlay, Eye, Lightbulb, Plus } from 'lucide-react'
import { db } from '../../database/db'
import { BUILT_IN, customStatusOf, type StatusOf, type WithStatus } from '../../core/model/status'
import type { Status } from '../../core/model/schemas'
import { openForm } from '../../app/FormDialog'
import { act } from '../../app/hooks'
import { Select } from '../../ui'

/*
 * How a status looks, and choosing or adding one: the same on every screen. The sign says what it works like, the
 * colour which one it is. The colours of the built-in ones are in ui.css ([data-status]).
 */

const ICONS: Record<string, React.ElementType> = {
  Backlog: CircleDashed, Todo: Circle, 'In Progress': CirclePlay, 'In Review': Eye, Done: CircleCheck, Cancelled: Ban,
  Idea: Lightbulb, Active: CirclePlay, Paused: CirclePause,
}
/** Colours to choose from; each is clear on the light and the dark theme. */
export const STATUS_COLORS = ['#4f6ef7', '#7c5ce0', '#c24fa0', '#d9534f', '#c9822b', '#2f9e6b', '#1f93a8', '#5c6675']
const WORKS_LIKE: Record<string, string> = {
  Backlog: 'For later', Todo: 'Can be started', 'In Progress': 'Being worked on', 'In Review': 'Waits for a check',
  Done: 'Finished, counts as progress', Cancelled: 'Won’t be done, leaves the progress',
  Idea: 'Not decided yet', Active: 'Being worked on, follows GitHub', Paused: 'Stopped for now',
}

// One subscription for the whole page: every row of a long list asks for these.
let all: Status[] = []
const listeners = new Set<() => void>()
let watching: { unsubscribe(): void } | null = null
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  watching ??= liveQuery(() => db.statuses.toArray()).subscribe(rows => {
    all = rows.filter(s => !s.deletedAt).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    listeners.forEach(l => l())
  })
  return () => {
    listeners.delete(fn)
    if (!listeners.size) { watching?.unsubscribe(); watching = null }
  }
}
/** The statuses the person added, without Trash. */
export const useStatuses = () => useSyncExternalStore(subscribe, () => all)

export function StatusIcon({ base, color, size = 14 }: { base: string; color?: string; size?: number }) {
  return <span className="status-icon" data-status={base} style={color ? { '--status': color } as React.CSSProperties : undefined} aria-hidden="true">
    {React.createElement(ICONS[base] ?? Circle, { size })}
  </span>
}

/** A record's status as text with its sign. */
export function StatusLabel({ record, className = '' }: { record: WithStatus; className?: string }) {
  const custom = customStatusOf(record, useStatuses())
  return <span className={`status-label ${className}`}><StatusIcon base={record.status} color={custom?.color} size={13} />{custom?.title ?? record.status}</span>
}

export interface StatusChoice { value: string; label: string; base: string; color?: string; icon: React.ReactNode }
/** Everything a task or project can be, in order of the work: each built-in one, then the person's own that work like it. */
export function useStatusChoices(of: StatusOf): StatusChoice[] {
  const mine = useStatuses()
  return useMemo(() => BUILT_IN[of].flatMap(base => [
    { value: base, label: base, base, icon: <StatusIcon base={base} /> },
    ...mine.filter(s => s.for === of && s.base === base).map(s => ({ value: s.id, label: s.title, base, color: s.color, icon: <StatusIcon base={base} color={s.color} /> })),
  ]), [mine, of])
}
/** The choice a record has now. */
export const statusValue = (record: WithStatus, mine: readonly Status[]) => customStatusOf(record, mine)?.id ?? record.status
/** What to save for a choice. */
export const statusPatch = (choice: Pick<StatusChoice, 'value' | 'base'>): Record<string, string> => (choice.value === choice.base ? { status: choice.base } : { customStatus: choice.value })

/** Add a status, or change the name and colour of one. `then` gets the new one. */
export function statusForm(of: StatusOf, { edit, base, then }: { edit?: Status; base?: string; then?: (s: Status) => unknown } = {}) {
  openForm({
    title: edit ? 'Change the status' : `New ${of} status`,
    description: edit ? undefined : `You can use it on every ${of}. Change or remove it in Settings.`,
    submitLabel: edit ? 'Save' : 'Add status',
    fields: [
      { key: 'title', label: 'Name', required: true, initial: edit?.title, placeholder: of === 'task' ? 'Testing' : 'Waiting for the client' },
      { key: 'color', label: 'Colour', type: 'color', initial: edit?.color ?? STATUS_COLORS[1], swatches: STATUS_COLORS },
      ...(edit ? [] : [{
        key: 'base', label: 'Works like', type: 'select' as const, required: true, initial: base ?? (of === 'task' ? 'In Progress' : 'Active'),
        hint: 'Progress, GitHub and agents treat it like this one. It can’t be changed later.',
        options: BUILT_IN[of].map(s => ({ value: s, label: s, description: WORKS_LIKE[s], icon: <StatusIcon base={s} /> })),
      }]),
    ],
    onSubmit: async values => {
      const saved = edit ? await act<Status>('status.update', { id: edit.id, title: values.title, color: values.color })
        : await act<Status>('status.create', { ...values, for: of }, { quiet: !!then })
      if (!saved) return 'It wasn’t saved.'
      await then?.(saved)
    },
  })
}

const NEW = 'new-status'
export const NEW_STATUS = { value: NEW, label: 'New status…', icon: <Plus size={14} /> }

/** Choose the status of a task or project, or add one and choose it. */
export function StatusSelect({ record, of, onChange, label = 'Status', ...look }: { record: WithStatus; of: StatusOf; label?: string; size?: 's' | 'm'; variant?: 'field' | 'ghost'; onChange: (patch: Record<string, string>) => void }) {
  const mine = useStatuses()
  const choices = useStatusChoices(of)
  return <Select {...look} label={label} value={statusValue(record, mine)} searchable={choices.length > 12}
    options={[...choices.map(({ value, label, icon }) => ({ value, label, icon })), { ...NEW_STATUS, divided: true }]}
    onChange={v => {
      if (v === NEW) return statusForm(of, { base: record.status, then: s => onChange({ customStatus: s.id }) })
      const choice = choices.find(c => c.value === v)
      if (choice) onChange(statusPatch(choice))
    }} />
}
