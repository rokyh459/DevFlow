import { DAY_MINUTES, placeOf } from '@devflow/core/routine/plan'
import { z } from 'zod'
import { db } from '@devflow/core/database/db'
import { BASE_KEYS, scheduleSchema, type Habit, type LogEntry, type Routine } from '@devflow/core/model/schemas'
import { dayId, plusDays } from '@devflow/core/routine/day'
import { changedRoutine, newRoutine, today } from '@devflow/core/routine/history'
import { getRoutinePrefs, ROUTINE_PREFS_KEY, routinePrefsSchema } from '@devflow/core/routine/prefs'
import { dateText, habitDay, hasDay, weekdaysOf } from '@devflow/core/routine/schedule'
import { isWeekend, timed } from '@devflow/core/routine/times'
import { movedTo } from '@devflow/core/routine/today'
import { createInput, quoted } from '@devflow/core/actions/entities/shared'
import { ActionError, defineAction, type ActionContext } from '@devflow/core/actions/registry'

/*
 * What a routine needs beyond adding, changing and trashing it (entities.ts). All internal: agents get tools of
 * their own for the routine, not one for each of these.
 */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const which = { type: z.enum(['routine', 'habit']), id: z.string() }

defineAction({
  name: 'routine.pause', title: 'Pause a routine or a habit', internal: true,
  description: 'From a day on, until a day or until it is resumed. The days of a pause count neither for nor against a streak.',
  input: z.object({ ...which, from: date.optional(), to: date.nullable().default(null), reason: z.string().trim().max(200).default('') }).strict(),
  async run(ctx, { type, id, from, to, reason }) {
    const row = await ctx.need(type, id) as Routine | Habit, start = from ?? await today(ctx)
    if (to && to < start) throw new ActionError('The pause ends before it starts.')
    // One pause at a time: a new one takes the place of what it overlaps.
    const rest = row.pauses.filter(p => (p.to && p.to < start) || (to && p.from > to))
    const pauses = [...rest, { from: start, to, reason }].sort((a, b) => a.from.localeCompare(b.from))
    return { result: await ctx.update(type, id, { pauses }), summary: `Paused${quoted(row.title)}${to ? ` until ${to}` : ''}` }
  },
})

defineAction({
  name: 'routine.resume', title: 'Resume a routine or a habit', internal: true,
  description: 'Ends its pause: today counts again.',
  input: z.object(which).strict(),
  async run(ctx, { type, id }) {
    const row = await ctx.need(type, id) as Routine | Habit, now = await today(ctx), last = plusDays(now, -1)
    const pauses = row.pauses.flatMap(p => (p.to && p.to < now ? [p] : p.from < now ? [{ ...p, to: last }] : []))
    return { result: await ctx.update(type, id, { pauses }), summary: `Resumed${quoted(row.title)}` }
  },
})

defineAction({
  name: 'routine.archive', title: 'Archive a routine or a habit', internal: true,
  description: 'It isn’t asked for from today on, and its history stays.',
  input: z.object({ ...which, archived: z.boolean() }).strict(),
  async run(ctx, { type, id, archived }) {
    const row = await ctx.need(type, id) as Routine | Habit, now = await today(ctx)
    // The time in the archive counts as a pause, so what comes back isn't full of missed days.
    const away = !archived && row.archivedOn && row.archivedOn < now ? [...row.pauses.map(p => (p.to ? p : { ...p, to: plusDays(now, -1) })), { from: row.archivedOn, to: plusDays(now, -1), reason: 'Archived' }] : row.pauses
    return { result: await ctx.update(type, id, { archivedOn: archived ? row.archivedOn ?? now : null, pauses: away }), summary: `${archived ? 'Archived' : 'Brought back'}${quoted(row.title)}` }
  },
})

defineAction({
  name: 'routine.onDay', title: 'Change a routine on one day', internal: true,
  description: 'skip leaves it out of a day and restore puts it back; copy gives the day a routine of its own, with the habits it has then, and leaves the usual one out.',
  input: z.object({ id: z.string(), date, what: z.enum(['skip', 'restore', 'copy']) }).strict(),
  async run(ctx, { id, date: on, what }) {
    const routine = await ctx.need('routine', id), { schedule } = routine
    if (on < await today(ctx)) throw new ActionError('That day is over.')
    if (what === 'restore') return { result: await ctx.update('routine', id, { schedule: { ...schedule, skip: schedule.skip?.filter(d => d !== on) } }), summary: `Put${quoted(routine.title)} back on ${dateText(on)}` }
    if (!hasDay(schedule, on)) throw new ActionError(`${routine.title} isn’t on that day.`)
    // Only days to come change, so there is nothing to keep of the schedule it had.
    await ctx.update('routine', id, { schedule: { ...schedule, skip: [...schedule.skip ?? [], on] } })
    if (what === 'skip') return { result: { id }, summary: `Left${quoted(routine.title)} out of ${dateText(on)}` }
    const prefs = await getRoutinePrefs(), day = await ctx.get('day', dayId(on)), moved = movedTo(day?.blocks, id), usual = timed(routine, isWeekend(on, prefs.weekend))
    const made = await ctx.create('routine', { ...plain(usual), ...(moved ?? {}), weekend: null, pauses: [], past: [], schedule: { kind: 'once', dates: [on] } })
    const log: Record<string, LogEntry> = {}
    const habits = (await db.habits.where('routineId').equals(id).toArray()).filter(h => !h.deletedAt && habitDay(h, routine, on) !== 'off').sort((a, b) => a.order - b.order)
    for (const h of habits) {
      const own = timed(h, isWeekend(on, prefs.weekend)), copy = await ctx.create('habit', { ...plain(own), routineId: made.id, schedule: null, weekend: null, pauses: [], past: [], startDate: on, endDate: null })
      // What was done of it already that day goes along.
      if (day?.log[h.id]) log[copy.id] = { ...day.log[h.id], at: ctx.now }
    }
    if (day && (moved || Object.keys(log).length)) { const { [id]: _, ...blocks } = day.blocks; await ctx.update('day', day.id, { blocks, log: { ...day.log, ...log } }) }
    return { result: { id: made.id }, summary: `Changed${quoted(routine.title)} on ${dateText(on)} only` }
  },
})
/** A record's own fields, to make another like it. */
const plain = <T extends object>(r: T) => Object.fromEntries(Object.entries(r).filter(([k]) => !BASE_KEYS.includes(k as never)))

const routineInput = createInput('routine'), habitInput = createInput('habit').omit({ routineId: true, order: true })
defineAction({
  name: 'routine.make', title: 'Add a routine with its habits', internal: true,
  description: 'A routine and its habits in one go, so one Undo takes all of it back.',
  input: z.object({ routine: routineInput, habits: z.array(habitInput).max(50).default([]) }).strict(),
  async run(ctx, { routine, habits }) {
    const made = await makeOne(ctx, routine, habits)
    return { result: made, summary: `Added routine${quoted(made.title)}${habits.length ? ` with ${habits.length} habit${habits.length === 1 ? '' : 's'}` : ''}` }
  },
})
async function makeOne(ctx: ActionContext, routine: z.infer<typeof routineInput>, habits: z.infer<typeof habitInput>[]) {
  const order = Math.max(0, ...(await db.routines.toArray()).map(r => r.order)) + 1
  const made = await ctx.create('routine', { ...await newRoutine('routine', ctx, routine), order: routine.order || order })
  for (const [i, h] of habits.entries()) await ctx.create('habit', await newRoutine('habit', ctx, { ...h, routineId: made.id, order: i + 1 }))
  return made
}

defineAction({
  name: 'routine.fromTemplate', title: 'Add the routines of a template', internal: true,
  description: 'All of them in one go, so one Undo takes all of it back. keep: routines there already that stay only on other days.',
  input: z.object({ title: z.string(), routines: z.array(z.object({ routine: routineInput, habits: z.array(habitInput).max(50).default([]) }).strict()).min(1).max(20), keep: z.array(z.object({ id: z.string(), schedule: scheduleSchema }).strict()).max(50).default([]) }).strict(),
  async run(ctx, { title, routines, keep }) {
    const { weekend } = await getRoutinePrefs(), made: Routine[] = []
    for (const { id, schedule } of keep) {
      const r = await ctx.need('routine', id), left = weekdaysOf(schedule), only = left && [false, true].filter(w => left.some(d => weekend.includes(d) === w))
      const at = only?.length === 1 && r.weekend ? { ...timed({ time: r.time, minutes: r.minutes, weekend: r.weekend }, only[0]), weekend: null } : {}
      await ctx.update('routine', id, await changedRoutine('routine', ctx, r, { schedule, ...at }))
      // Habits with days of their own would stay on the days it leaves.
      for (const h of await db.habits.where('routineId').equals(id).toArray()) {
        const s = h.schedule
        if (h.deletedAt || h.archivedOn || !s || !left) continue
        const days = (s.kind === 'daily' ? [] : s.kind === 'weekdays' ? s.days : null)?.filter(d => left.includes(d))
        if (!days) continue
        if (s.kind === 'daily') await ctx.update('habit', h.id, await changedRoutine('habit', ctx, h, { schedule: null }))
        else if (!days.length) await ctx.update('habit', h.id, { archivedOn: await today(ctx) })
        else if (s.kind === 'weekdays' && days.length < s.days.length) await ctx.update('habit', h.id, await changedRoutine('habit', ctx, h, { schedule: { ...s, days } }))
      }
    }
    for (const { routine, habits } of routines) made.push(await makeOne(ctx, routine, habits))
    return { result: { ids: made.map(r => r.id) }, summary: `Added${quoted(title)}${made.length > 1 ? `: ${made.length} routines` : ''}` }
  },
})

defineAction({
  name: 'day.log', title: 'Record a habit', internal: true, quiet: true,
  description: 'Sets what was done of a habit on a day: a value, a value added, skipped, or nothing again (clear).',
  input: z.object({
    habitId: z.string(), date: date.optional(), value: z.number().min(0).optional(), add: z.number().optional(),
    skipped: z.boolean().optional(), reason: z.string().trim().max(200).optional(), note: z.string().trim().max(2000).optional(), clear: z.boolean().optional(),
  }).strict(),
  async run(ctx, i) {
    const habit = await ctx.need('habit', i.habitId), now = await today(ctx), on = i.date ?? now
    if (on > now) throw new ActionError('That day hasn’t come yet.')
    const id = dayId(on), day = await ctx.get('day', id) ?? await ctx.create('day', { date: on }, id)
    const { [habit.id]: was, ...others } = day.log
    if (i.clear) return { result: await ctx.update('day', id, { log: others }), summary: `Cleared${quoted(habit.title)}` }
    const entry = { ...was, at: ctx.now }
    // Set by hand, it is the person's from now on.
    if (i.value !== undefined || i.add !== undefined || i.skipped !== undefined) delete entry.auto
    if (i.value !== undefined) entry.value = i.value
    // Amounts like 0.1 added ten times stay round.
    if (i.add !== undefined) entry.value = Math.max(0, Math.round(((was?.value ?? 0) + i.add) * 1000) / 1000)
    if (i.skipped !== undefined) entry.skipped = i.skipped
    else if (i.value !== undefined || i.add !== undefined) delete entry.skipped
    if (!entry.skipped) { delete entry.skipped; delete entry.reason } else if (i.reason !== undefined) entry.reason = i.reason
    if (i.note !== undefined) { if (i.note) entry.note = i.note; else delete entry.note }
    return { result: await ctx.update('day', id, { log: { ...others, [habit.id]: entry } }), summary: i.skipped ? `Skipped${quoted(habit.title)}` : `Recorded${quoted(habit.title)}` }
  },
})

const partial = routinePrefsSchema.shape
defineAction({
  name: 'routine.prefs.update', title: 'Change the routine’s settings', internal: true,
  description: 'When the day ends, the week’s first day, the parts of the day, how streaks are counted, planning, the journal, reminders and the focus timer.',
  input: z.object({
    dayEnds: partial.dayEnds.optional(), weekStart: partial.weekStart.optional(), weekend: partial.weekend.optional(), moveDays: z.boolean().optional().describe('With weekend: what is on the old weekdays or weekend goes to the new'),
    parts: z.object({ morning: z.string(), afternoon: z.string(), evening: z.string() }).partial().optional(),
    streak: z.object({ skipsKeep: z.boolean(), grace: z.number() }).partial().optional(),
    remind: z.object({ later: z.number(), streakAt: z.string() }).partial().optional(),
    plan: z.object({ from: z.string(), to: z.string(), minutes: z.number(), unfinished: z.string(), events: z.boolean() }).partial().optional(),
    review: z.object({ mood: z.boolean(), energy: z.boolean(), day: z.array(z.string()), week: z.array(z.string()), remindDay: z.boolean(), dayAt: z.string(), remindWeek: z.boolean(), weekday: z.number(), weekAt: z.string() }).partial().optional(),
    focus: z.object({ work: z.number(), short: z.number(), long: z.number(), rounds: z.number(), autoBreak: z.boolean(), autoWork: z.boolean(), autoStep: z.boolean() }).partial().optional(),
  }).strict(),
  async run(ctx, { moveDays, ...patch }) {
    const before = await getRoutinePrefs()
    const r = routinePrefsSchema.safeParse({ ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), parts: { ...before.parts, ...patch.parts }, streak: { ...before.streak, ...patch.streak }, remind: { ...before.remind, ...patch.remind }, focus: { ...before.focus, ...patch.focus }, plan: { ...before.plan, ...patch.plan }, review: { ...before.review, ...patch.review } })
    if (!r.success) throw new ActionError(r.error.issues[0].message)
    const { morning, afternoon, evening } = r.data.parts
    if (!(morning < afternoon && afternoon < evening)) throw new ActionError('Morning, afternoon and evening have to start in that order.')
    if (placeOf(r.data.plan.from, r.data.dayEnds) >= (placeOf(r.data.plan.to, r.data.dayEnds) || DAY_MINUTES)) throw new ActionError('The hours you plan have to end after they start, before the day ends.')
    if (JSON.stringify(r.data) !== JSON.stringify(before)) await ctx.put('kv', ROUTINE_PREFS_KEY, { key: ROUTINE_PREFS_KEY, value: r.data })
    if (moveDays) {
      const same = (a: number[], b: number[]) => a.length === b.length && a.every(d => b.includes(d)), rest = (w: number[]) => [1, 2, 3, 4, 5, 6, 0].filter(d => !w.includes(d))
      for (const type of ['routine', 'habit'] as const) for (const x of await db.entityTable(type).toArray() as (Routine | Habit)[]) {
        const s = x.schedule
        if (x.deletedAt || s?.kind !== 'weekdays') continue
        const days = same(s.days, before.weekend) ? r.data.weekend : same(s.days, rest(before.weekend)) ? rest(r.data.weekend) : null
        if (days) await ctx.update(type, x.id, await changedRoutine(type, ctx, x, { schedule: { ...s, days } }))
      }
    }
    return { result: r.data, summary: 'Changed the routine’s settings' }
  },
})
