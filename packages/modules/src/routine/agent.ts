import { z } from 'zod'
import { db } from '@devflow/core/database/db'
import { ActionError, getAction } from '@devflow/core/actions/registry'
import { createInput, updateInput } from '@devflow/core/actions/entities/shared'
import { unpacked } from '@devflow/core/agent/compact'
import type { ToolKit } from '@devflow/core/agent/kit'
import type { Sent } from '@devflow/core/agent/tools/types'
import { isLive, taskKey } from '@devflow/core/model/plan'
import type { Day, Habit } from '@devflow/core/model/schemas'
import { dayAt, plusDays } from '@devflow/core/routine/day'
import { askedIn, kept, valuesOf } from '@devflow/core/routine/insights'
import { unfinishedOf } from '@devflow/core/routine/plan'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { pausedOn, scheduleText } from '@devflow/core/routine/schedule'
import { standingOf } from '@devflow/core/routine/streak'
import { ROUTINE_TEMPLATES, routinesFrom, scheduleOf } from '@devflow/core/routine/templates'
import { dayView } from '@devflow/core/routine/today'
import { isOn } from '@devflow/core/modules/flags'

/*
 * The daily routine for agents: what they read, and which actions they may run. The journal is in none of it, and
 * putting a routine in Google Calendar is the person's to turn on, since that writes to Google.
 */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
export const routineGetInput = z.object({
  what: z.enum(['day', 'dates', 'all', 'templates', 'history', 'actions']).default('day').describe('dates: `days` days from date; actions: what routine_write takes'),
  date: date.optional(), days: z.number().int().min(1).max(366).optional(),
}).strict()

const live = async <T extends { deletedAt: string | null }>(rows: Promise<T[]>) => (await rows).filter(r => !r.deletedAt)
/** Only what says something. */
const lean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && !v.length)))

export async function readRoutine(i: z.infer<typeof routineGetInput>) {
  const [routines, habits, rows, prefs] = await Promise.all([live(db.routines.toArray()), live(db.habits.toArray()), db.days.toArray(), getRoutinePrefs()])
  const days = new Map<string, Day>(rows.map(d => [d.date, d])), today = dayAt(new Date(), prefs.dayEnds), byId = new Map(routines.map(r => [r.id, r]))
  const measured = (h: Habit) => ({ measure: h.measure, target: h.target, unit: h.unit, ...(h.checkedBy === 'me' ? {} : { checkedBy: h.checkedBy }) })
  if (i.what === 'all') {
    const both = (x: (typeof routines)[number] | Habit) => ({ id: x.id, title: x.title, icon: x.icon, days: x.schedule && scheduleText(x.schedule, prefs.weekStart, prefs.weekend), schedule: x.schedule, time: x.time, part: x.time || x.part === 'any' ? null : x.part, minutes: x.minutes, weekend: x.weekend, remind: x.remind, projectId: x.projectId, order: x.order, paused: !!pausedOn(x.pauses, today), pauses: x.pauses.filter(p => !p.to || p.to >= today), archived: !!x.archivedOn })
    const steps = (id: string | null) => habits.filter(h => (byId.has(h.routineId ?? '') ? h.routineId : null) === id).sort((a, b) => a.order - b.order).map(h => lean({ ...both(h), ...measured(h), startDate: h.startDate, endDate: h.endDate }))
    const gone = async (type: 'routine' | 'habit', rows: Promise<{ id: string; title: string; deletedAt: string | null }[]>) => (await rows).filter(r => r.deletedAt).map(r => ({ type, id: r.id, title: r.title }))
    return { today, weekend: prefs.weekend, dayEnds: prefs.dayEnds, routines: routines.sort((a, b) => a.order - b.order).map(r => lean({ ...both(r), color: r.color, habits: steps(r.id) })), habitsOnTheirOwn: steps(null), inTrash: [...await gone('routine', db.routines.toArray()), ...await gone('habit', db.habits.toArray())] }
  }
  if (i.what === 'templates') {
    // As routine.fromTemplate takes them.
    return { templates: [...await live(db.routineTemplates.toArray()), ...ROUTINE_TEMPLATES].map(t => ({ title: t.title, routines: routinesFrom(t.blocks, scheduleOf(t.days, prefs.weekend)).map(({ routine, habits: own }) => ({ routine: lean(routine), habits: own.map(h => lean(h)) })) })) }
  }
  if (i.what === 'dates') {
    const from = i.date ?? today
    return { today, dates: Array.from({ length: Math.min(i.days ?? 7, 62) }, (_, n) => {
      const on = plusDays(from, n), v = dayView(routines, habits, days, on, prefs), groups = v.parts.flatMap(p => p.groups)
      return lean({ date: on, ...(on > today ? {} : { done: v.done, of: v.total }), routines: groups.flatMap(g => (g.routine ? [lean({ id: g.routine.id, title: g.routine.title, time: g.routine.time, onlyThen: g.routine.schedule.kind === 'once' })] : [])),
        habits: groups.flatMap(g => g.items.filter(x => !g.routine || x.habit.schedule?.kind === 'once').map(x => x.habit.title)), leftOut: v.skipped.map(s => s.title), planned: Object.values(days.get(on)?.blocks ?? {}).length || null })
    }) }
  }
  if (i.what === 'history') {
    const from = plusDays(today, 1 - (i.days ?? 28)), asked = askedIn({ routines, habits, days }, from, today, today, prefs)
    return { from, to: today, habits: habits.filter(h => !h.archivedOn).map(h => {
      const own = asked.filter(a => a.habit.id === h.id), { done, of } = kept(own), s = standingOf(h, byId.get(h.routineId ?? ''), days, today, prefs)
      return lean({ id: h.id, title: h.title, done, of, streak: isOn('routine.streaks') && `${s.streak} (best ${s.best}) ${s.counted}s`, strength: Math.round(s.strength * 100) / 100, notDone: own.filter(a => a.result !== 'done').map(a => a.date), ...(h.measure === 'check' ? {} : { unit: h.measure === 'timer' ? 'min' : h.unit, values: Object.fromEntries(valuesOf(h, days, from, today).map(v => [v.date, v.value])) }) })
    }) }
  }
  const on = i.date ?? today, view = dayView(routines, habits, days, on, prefs), projects = new Map((await db.projects.toArray()).map(p => [p.id, p])), tasks = new Map((await db.tasks.toArray()).filter(isLive).map(t => [t.id, t]))
  const keyOf = (id: string | undefined) => { const t = id ? tasks.get(id) : undefined, p = t?.projectId ? projects.get(t.projectId) : undefined; return t && { task: t.number && p ? taskKey(t, p) : t.id, title: t.title } }
  return {
    date: on, ...(on === today ? {} : { today }), done: view.done, of: view.total,
    habits: view.parts.flatMap(p => p.groups.map(g => lean({
      part: p.part === 'any' ? null : p.part, routine: g.routine?.title, routineId: g.routine?.id, time: g.routine?.time,
      habits: g.items.map(x => lean({ id: x.habit.id, title: x.habit.title, state: x.state, from: x.at?.from, to: x.at?.to, value: x.entry?.value, ...measured({ ...x.habit, ...x.rule }), reason: x.entry?.reason, note: x.entry?.note, ...(x.period ? { soFar: `${x.period.done} of ${x.period.times} this ${x.period.per}` } : {}) })),
    }))),
    paused: view.paused.map(p => p.title),
    plan: Object.entries(days.get(on)?.blocks ?? {}).sort(([, a], [, b]) => (a.start ?? '~').localeCompare(b.start ?? '~')).map(([id, b]) => lean({ id, title: b.title ?? byId.get(b.routineId ?? '')?.title, ...keyOf(b.taskId), start: b.start, minutes: b.minutes, outcome: b.outcome })),
    ...(on === today ? { unfinishedBefore: unfinishedOf(days, tasks, today).map(u => ({ date: u.date, id: u.id, title: u.title })) } : {}),
  }
}

export interface LocalDef { name: string; description: string; input: z.ZodType }
const mine = { inCalendar: true } as const
const habitNew = createInput('habit')
const as = (name: string, description: string, input?: z.ZodType): LocalDef => ({ name, description, input: input ?? getAction(name)!.input })
const made = z.object({ routine: createInput('routine').omit(mine), habits: z.array(habitNew.omit({ routineId: true, order: true })).max(50).default([]) }).strict()
export const routineDefs = () => [
  as('routine.make', 'A routine with its habits, in order', made),
  as('routine.fromTemplate', 'Several routines in one go, such as one of routine_get what:templates. keep: routines already there that stay only on other days', z.object({ title: z.string(), routines: z.array(made).min(1).max(20), keep: (getAction('routine.fromTemplate')!.input as z.ZodObject).shape.keep }).strict()),
  as('routine.update', 'Give only what changes. order sorts the list', (updateInput('routine') as z.ZodObject).omit(mine)),
  as('habit.create', 'Without routineId it is on its own', habitNew),
  as('habit.update', 'Days gone by keep what was asked of them', updateInput('habit')),
  as('routine.pause', 'type says whether id is a routine or a habit'), as('routine.resume', ''), as('routine.archive', ''),
  as('routine.delete', 'To Trash, with its habits'), as('habit.delete', 'To Trash'), as('routine.restore', 'From Trash'), as('habit.restore', 'From Trash'),
  as('routine.onDay', 'One day only: skip, restore, or copy, which gives the day its own routine to change (its id is returned)'),
  as('day.log', 'check: value 1. clear takes the entry away. Only what the person said they did'),
  as('day.plan', 'Without id: a new block, for taskId, title or routineId (another time on that day only)'),
  as('day.carry', 'Unfinished blocks: to a day, or null to drop'),
]
/** What the lines of the actions can't say. They are read with routine_get, not listed: every agent would carry them on every request. */
export const ABOUT_ACTIONS = `routine_write takes changes: [{ action, input }]. text unless a type is given, ? optional, = default. Dates are YYYY-MM-DD, today when left out; times HH:MM.
A habit in a routine starts when the one before it ends unless it has a time. weekend: {time, minutes} is for other times on weekend days; for a habit only on some days, give it a schedule.
For something on one date use schedule once: a routine of its own, or a habit in a routine, which brings the routine along that day. Give the whole schedule when changing it: routine_get what:all has it.
schedule: {kind: "daily"} | {kind: "weekdays", days: [0-6, 0 is Sunday], every?: weeks, from?} | {kind: "interval", every, unit: "day"|"week", from: date} | {kind: "monthdays", days: [1-31], every?: months, from?} | {kind: "monthweek", nth: 1-4|-1 (last), day: 0-6, every?: months, from?} | {kind: "once", dates: [date]} | {kind: "times", times, per: "week"|"month"}. Each also takes starts?, ends?, skip?: [date], also?: [date].`
/** One of them by name, or an error that says which there are. */
export function defOf(defs: LocalDef[], name: string) {
  const def = defs.find(d => d.name === name)
  if (!def) throw new ActionError(`There is no action “${name}” here. Use: ${defs.map(d => d.name).join(', ')}.`)
  return def
}

export function addRoutineTools({ add, push, perform, resolveIds, signature, lines }: ToolKit) {
  /* The person's day. Changes in DevFlow only, so nobody is asked; Undo takes each back. */
  const routineChanges = routineDefs()
  add('routine_get', 'Read the daily routine', 'The person’s habits and plan of a day, a run of dates, all routines, templates, or their history.', routineGetInput, { readOnlyHint: true }, async i => (i.what === 'actions' ? `${ABOUT_ACTIONS}\n${lines(routineChanges)}` : readRoutine(i)))
  push({
    name: 'routine_write', title: 'Change the daily routine', covers: routineChanges.map(d => d.name),
    description: 'Change routines and habits, plan a day, or record: day.log(habitId, value). First read routine_get what:actions.',
    inputSchema: { type: 'object', required: ['changes'], properties: { changes: { type: 'array', items: { type: 'object', required: ['action', 'input'], properties: { action: { type: 'string' }, input: { type: 'object' } } } } } },
    annotations: {},
    async run(raw, agent) {
      const parsed = z.object({ changes: z.array(z.object({ action: z.string(), input: z.unknown() }).strict()).min(1).max(20) }).strict().safeParse(raw)
      if (!parsed.success) throw new ActionError('Pass changes: [{ action, input }].')
      const ready: { action: string; input: unknown }[] = []
      for (const { action, input: given } of parsed.data.changes) {
        const def = defOf(routineChanges, action), input = await resolveIds(unpacked(given) as Sent | undefined, false)
        if (input?.routine && typeof input.routine === 'object') input.routine = await resolveIds(input.routine, false)
        if (Array.isArray(input?.habits)) input.habits = await Promise.all(input.habits.map(h => resolveIds(h, false)))
        const checked = def.input.safeParse(input ?? {})
        if (!checked.success) throw new ActionError(`${action}: ${checked.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}. It takes ${signature(def)}.`)
        ready.push({ action, input })
      }
      const results: object[] = []
      for (const { action, input } of ready) {
        try {
          const r = await perform(action, input, agent), id = (r.result as { id?: string } | null)?.id
          results.push({ summary: r.summary, ...(r.runId ? { runId: r.runId } : {}), ...(id && /make|create|plan/.test(action) ? { id } : {}) })
        } catch (e) {
          // What went before it is saved: say so, or it would be sent twice.
          if (!results.length) throw e
          return { ok: false, results, error: `${action}: ${(e as Error).message}`, note: `The first ${results.length} are saved; this one and what follows aren’t.` }
        }
      }
      return { ok: true, results }
    },
  })
}
