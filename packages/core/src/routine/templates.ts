import type { Habit, Routine, Schedule, Template, TemplateBlock } from '../model/schemas'
import { covers, hasDay, lastDay, weekdaysOf } from './schedule'
import { laterBy, minutesOf, timed } from './times'

/* Routines to start from: those that come with DevFlow, and the person's own, which have the same form. */

export type TemplateLike = Pick<Template, 'id' | 'title' | 'icon' | 'description' | 'days' | 'block' | 'blocks'>
type HabitLike = Partial<TemplateBlock['habits'][number]> & { title: string }
type BlockLike = Partial<Omit<TemplateBlock, 'habits'>> & { title: string; habits: HabitLike[] }
const block = (b: BlockLike): TemplateBlock => ({ icon: '', color: null, time: null, part: 'any', minutes: null, ...b, habits: b.habits.map(h => ({ icon: '', measure: 'check', target: null, unit: '', minutes: null, time: null, schedule: null, ...h })) })
const one = (id: string, days: Template['days'], at: Template['block'], description: string, b: BlockLike): TemplateLike => ({ id, title: b.title, icon: b.icon ?? '', description, days, block: at, blocks: [block(b)] })
const timer = (title: string, icon: string, target: number): HabitLike => ({ title, icon, measure: 'timer', target })
const check = (title: string, icon: string, minutes: number): HabitLike => ({ title, icon, minutes })

const MORNING: BlockLike = { title: 'Morning', icon: '🌅', color: '#c9822b', time: '07:00', part: 'morning', habits: [check('Drink a glass of water', '💧', 1), check('Make the bed', '🛏️', 2), timer('Stretch', '🤸', 10), check('Shower', '🚿', 10), check('Eat breakfast', '🥣', 15), check('Pick the three things that matter today', '🎯', 5)] }
const START: BlockLike = { title: 'Start of work', icon: '💻', color: '#4f6ef7', time: '09:00', part: 'morning', habits: [check('Plan the day', '🗓️', 10), check('Go through email and messages', '📬', 15), check('Review open pull requests', '🔍', 20), timer('Focused work', '🧠', 90)] }
const END: BlockLike = { title: 'End of work', icon: '🌇', color: '#7c5ce0', time: '17:30', part: 'evening', habits: [check('Commit and push what is open', '⬆️', 5), check('Write down where I stopped', '📝', 5), check('Look at tomorrow', '👀', 5), check('Clear the desk', '🧹', 5)] }
const EVENING: BlockLike = { title: 'Evening', icon: '🌙', color: '#5c6675', time: '21:30', part: 'evening', habits: [timer('Tidy up', '🧺', 10), check('Prepare tomorrow', '🎒', 5), check('Put screens away', '📵', 1), { title: 'Read', icon: '📖', measure: 'amount', target: 10, unit: 'pages', minutes: 20 }] }
const SLOW: BlockLike = { title: 'Slow morning', icon: '☕', color: '#c9822b', time: '09:00', part: 'morning', habits: [check('Drink a glass of water', '💧', 1), check('Make a good breakfast', '🍳', 30), timer('Read or listen to music', '🎧', 30), check('Shower', '🚿', 15)] }
const RESET: BlockLike = { title: 'Home reset', icon: '🧺', color: '#1f93a8', time: '11:00', part: 'morning', habits: [check('Start the laundry', '👕', 10), timer('Clean one room', '🧽', 30), check('Water the plants', '🪴', 5), check('Shop for the week', '🛒', 45)] }
const OUT: BlockLike = { title: 'Out and active', icon: '🥾', color: '#2f9e6b', time: '14:00', part: 'afternoon', habits: [timer('Walk, ride or play', '🚴', 60), check('Meet or call someone', '📞', 30)] }
const LATE: BlockLike = { title: 'Late evening', icon: '🌙', color: '#5c6675', time: '22:30', part: 'evening', habits: [check('Look back on the day', '💭', 5), check('Put screens away', '📵', 1), { title: 'Read', icon: '📖', measure: 'amount', target: 20, unit: 'pages', minutes: 30 }] }

export const ROUTINE_TEMPLATES: TemplateLike[] = [
  one('week-morning', 'weekdays', 'morning', 'Wake up, move and set the day.', MORNING),
  one('week-start', 'weekdays', 'morning', 'A calm start and time to focus.', START),
  one('week-end', 'weekdays', 'evening', 'Close the workday and leave it behind.', END),
  one('week-evening', 'weekdays', 'evening', 'Wind down for a good night.', EVENING),
  one('week-study', 'weekdays', 'evening', 'A little every day adds up.', { title: 'Study', icon: '📚', color: '#1f93a8', time: '19:00', part: 'evening', habits: [check('Go over yesterday’s notes', '🗒️', 10), timer('Study', '✍️', 45), { title: 'Practise', icon: '🧩', measure: 'amount', target: 5, unit: 'exercises', minutes: 20 }, check('Sum up what I learnt', '💡', 5)] }),
  {
    id: 'week-day', title: 'Full workday', icon: '🗓️', description: 'From waking up to lights out, with lunch kept free.', days: 'weekdays', block: 'day',
    blocks: [MORNING, START, { title: 'Lunch', icon: '🍽️', color: '#2f9e6b', time: '12:30', part: 'afternoon' as const, minutes: 45, habits: [] }, END, EVENING].map(block),
  },
  one('end-morning', 'weekend', 'morning', 'No rush: breakfast, a book, a shower.', SLOW),
  one('end-home', 'weekend', 'morning', 'The chores in one go, and then they are done.', RESET),
  one('end-out', 'weekend', 'afternoon', 'Fresh air and people.', OUT),
  one('end-evening', 'weekend', 'evening', 'A later end to the day.', LATE),
  { id: 'end-day', title: 'Full day off', icon: '🛋️', description: 'A slow start, chores, fresh air and a late evening.', days: 'weekend', block: 'day', blocks: [SLOW, RESET, OUT, LATE].map(block) },
  one('any-health', 'any', 'any', 'Water, movement, sleep and less sugar.', {
    title: 'Health', icon: '🌿', color: '#2f9e6b', habits: [
      { title: 'Drink water', icon: '💧', measure: 'amount', target: 8, unit: 'glasses' }, timer('Walk', '🚶', 30), { title: 'Work out', icon: '🏋️', minutes: 45, schedule: { kind: 'times', times: 3, per: 'week' } },
      { title: 'Sugary snacks', icon: '🍬', measure: 'avoid', target: 0 }, { title: 'Sleep', icon: '😴', measure: 'number', unit: 'hours' }, { title: 'Weight', icon: '⚖️', measure: 'number', unit: 'kg', schedule: { kind: 'weekdays', days: [1] } },
    ],
  }),
]

const rest = (days: readonly number[]) => [1, 2, 3, 4, 5, 6, 0].filter(d => !days.includes(d))
export const scheduleOf = (days: Template['days'], weekend: readonly number[]): Schedule => (days === 'any' ? { kind: 'daily' } : { kind: 'weekdays', days: days === 'weekend' ? [...weekend] : rest(weekend) })

/** What adding a template makes of its blocks. */
export const routinesFrom = (blocks: readonly TemplateBlock[], schedule: Schedule) => blocks.map(({ habits, ...b }) => ({
  routine: { ...b, schedule, ...(b.time ? { remind: 0 } : {}) },
  // One that asks for days the routine doesn't have is on the routine's instead.
  habits: habits.map(h => ({ ...h, schedule: h.schedule && (weekdaysOf(h.schedule) ?? [0]).some(d => !weekdaysOf(h.schedule!) || !weekdaysOf(schedule) || weekdaysOf(schedule)!.includes(d)) ? h.schedule : null })),
}))

const span = (t: string, minutes: number) => { const a = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); return [a, a + Math.max(minutes, 1)] as const }
export interface Clash { routine: Routine; /** Its days without those of the template; null when none would be left. */ keep: Schedule | null }
/** Routines that are at the same time on the same days as one of the blocks. */
export function clashesWith(blocks: readonly TemplateBlock[], schedule: Schedule, routines: readonly Routine[], habits: readonly Habit[], weekend: readonly number[], today: string): Clash[] {
  const mine = weekdaysOf(schedule) ?? [0, 1, 2, 3, 4, 5, 6]
  return routines.filter(r => !r.deletedAt && !r.archivedOn && r.schedule.kind !== 'once' && (lastDay(r.schedule) ?? '9') >= today).flatMap((r): Clash[] => {
    const theirs = weekdaysOf(r.schedule) ?? [0, 1, 2, 3, 4, 5, 6], shared = theirs.filter(d => mine.includes(d))
    const own = habits.filter(h => h.routineId === r.id && !h.deletedAt && !h.archivedOn)
    const meets = shared.length && [false, true].some(w => {
      if (!shared.some(d => weekend.includes(d) === w) || !covers(r.schedule, weekend, w)) return false
      const t = timed(r, w)
      return blocks.some(b => {
        if (!b.time || !t.time) return b.title.toLowerCase() === r.title.toLowerCase()
        const [a, z] = span(b.time, lengthOfBlock(b)), [c, y] = span(t.time, minutesOf(t, own, w))
        return a < y && c < z
      })
    })
    if (!meets) return []
    const left = theirs.filter(d => !mine.includes(d)), { kind } = r.schedule
    const { starts, ends, skip, also } = r.schedule, every = r.schedule.kind === 'weekdays' ? { every: r.schedule.every, from: r.schedule.from } : {}
    return [{ routine: r, keep: left.length && (kind === 'daily' || kind === 'weekdays') ? clean({ kind: 'weekdays', days: left, ...every, starts, ends, skip, also }) : null }]
  })
}
const clean = (s: Schedule) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as Schedule
export const lengthOfBlock = (b: Pick<TemplateBlock, 'minutes' | 'habits'>) => b.minutes ?? b.habits.reduce((n, h) => n + ((h.measure === 'timer' ? h.target : h.minutes) ?? 0), 0)
export const endOfBlock = (b: TemplateBlock) => { const n = lengthOfBlock(b); return b.time && n ? laterBy(b.time, n) : null }

/** A routine and its habits as a block of a template, with the times and habits they have on such days. */
export function blockFrom(r: Routine, habits: readonly Habit[], weekend: readonly number[], atWeekend: boolean): TemplateBlock {
  const t = timed(r, atWeekend)
  return {
    title: r.title, icon: r.icon, color: r.color, time: t.time, part: r.part, minutes: t.minutes,
    habits: habits.filter(h => h.routineId === r.id && !h.deletedAt && !h.archivedOn && (!h.schedule || covers(h.schedule, weekend, atWeekend))).sort((a, b) => a.order - b.order).map(h => {
      const own = timed(h, atWeekend), s = h.schedule
      return { title: h.title, icon: h.icon, measure: h.measure, target: h.target, unit: h.unit, minutes: own.minutes, time: own.time, schedule: s && s.kind !== 'once' && s.kind !== 'daily' && !sameKind(s, weekend) ? clean({ ...s, starts: undefined, ends: undefined, skip: undefined, also: undefined }) : null }
    }),
  }
}
/** Only says weekdays or weekend, which the template says already. */
const sameKind = (s: Schedule, weekend: readonly number[]) => s.kind === 'weekdays' && (s.every ?? 1) === 1 && [weekend, rest(weekend)].some(l => l.length === s.days.length && l.every(d => s.days.includes(d)))
/** The routines someone has on weekdays or at the weekend, as one full day. */
export const dayFrom = (routines: readonly Routine[], habits: readonly Habit[], weekend: readonly number[], atWeekend: boolean, today: string) =>
  routines.filter(r => !r.deletedAt && !r.archivedOn && r.schedule.kind !== 'once' && covers(r.schedule, weekend, atWeekend) && (hasDay(r.schedule, today) || (lastDay(r.schedule) ?? '9') >= today))
    .map(r => blockFrom(r, habits, weekend, atWeekend)).sort((a, b) => (a.time ?? '~').localeCompare(b.time ?? '~'))
