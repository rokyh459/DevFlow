import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { doneLabel } from '@devflow/kit/data/format'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 27, 0, 30)) })
afterEach(() => { vi.useRealTimers() })
const at = (...d: [number, number, number, number, number]) => new Date(...d), time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

it('says when something was finished, with the time, by the days here', () => {
  for (const [d, says] of [[at(2026, 11, 27, 0, 5), 'Today'], [at(2026, 11, 26, 23, 55), 'Yesterday'], [at(2026, 11, 26, 0, 1), 'Yesterday']] as const) expect(doneLabel(d.toISOString())).toBe(`${says}, ${time(d)}`)
  const older = at(2026, 11, 14, 16, 5), last = at(2025, 11, 26, 9, 10)
  expect(doneLabel(older.toISOString())).toBe(`${older.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time(older)}`)
  expect(doneLabel(last.toISOString())).toContain('2025')
})
