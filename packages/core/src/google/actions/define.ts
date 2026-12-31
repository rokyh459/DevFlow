import { z } from 'zod'
import type { GoogleService } from '../config'

export type Detail = { label: string; text: string; code?: boolean }
interface GoogleActionDef<I = unknown> {
  name: string
  service: GoogleService
  title: string
  description: string
  input: z.ZodType<I>
  always?(i: I): boolean
  /** Small and frequent (a star, a cell): not kept in the log when the person does it. */
  minor?: boolean
  /** Works on a Doc or Sheet like on any file, so having only Docs connected is enough. */
  anyFile?: boolean
  preview(i: I): Promise<{ title: string; details: Detail[] }> | { title: string; details: Detail[] }
  run(i: I): Promise<{ result: unknown; summary: string }>
}
export const defs = new Map<string, GoogleActionDef>()
export const define = <I>(d: GoogleActionDef<I>) => { defs.set(d.name, d as GoogleActionDef) }
export const text = (label: string, value?: string | null): Detail[] => (value ? [{ label, text: value }] : [])

/* ── Calendar ── */

export const when = z.string().describe('ISO date-time with offset (2026-12-20T15:00:00+06:00), or a date (2026-12-20) for an all-day event')
export const at = (v: string, timeZone?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? { date: v } : { dateTime: v, ...(timeZone ? { timeZone } : {}) })
/** Google keeps what a change doesn't name, so going between all day and a time has to empty the other one. */
export const instead = (v: { date?: string; dateTime?: string; timeZone?: string }) => ({ date: null, dateTime: null, ...v }) as unknown as { date?: string; dateTime?: string }
export const show = (e: { start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string } }) => {
  const f = (x: { date?: string; dateTime?: string }) => x.dateTime ? new Date(x.dateTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : x.date ?? ''
  return `${f(e.start)} – ${f(e.end)}`
}
