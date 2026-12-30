import { vi } from 'vitest'
import { habitSchema, routineSchema, type Habit, type Routine } from '@devflow/core/model/schemas'
import { execute } from '../../../../tests/support/helpers'

export const base = { createdAt: '2026-03-01T08:00:00.000Z', updatedAt: '2026-03-01T08:00:00.000Z' }
export const habit = (over: Partial<Habit> = {}): Habit => habitSchema.parse({ id: 'h', title: 'Read', startDate: '2026-03-02', ...base, ...over })
export const routine = (over: Partial<Routine> = {}): Routine => routineSchema.parse({ id: 'r', title: 'Morning', ...base, ...over })
export const add = async (over: Record<string, unknown> = {}): Promise<Habit> => (await execute('habit.create', { title: 'Read', ...over })).result

/** The worker of vitest keeps real time for IndexedDB: only the date is set. */
export const on = (day: string, time = '12:00') => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${day}T${time}:00`)) }
