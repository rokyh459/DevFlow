import { z } from 'zod'
import { journalId, periodStart } from '@devflow/core/routine/day'
import { today } from '@devflow/core/routine/history'
import { isWritten } from '@devflow/core/routine/insights'
import { getRoutinePrefs } from '@devflow/core/routine/prefs'
import { ActionError, defineAction } from '@devflow/core/actions/registry'

const score = z.number().int().min(1).max(5).nullable()
/** Quiet and internal: no line in Activity, no agent's tool, and its summary never says what was written. */
defineAction({
  name: 'journal.write', title: 'Write in the journal', internal: true, quiet: true,
  description: 'Sets what is given of a day’s or a week’s entry; the rest stays.',
  input: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-22'), kind: z.enum(['day', 'week']).default('day'),
    mood: score.optional(), energy: score.optional(),
    answers: z.array(z.object({ question: z.string().max(300), answer: z.string().max(20_000) }).strict()).max(40).optional(), body: z.string().max(200_000).optional(),
  }).strict(),
  async run(ctx, { date: on, kind, ...patch }) {
    const now = await today(ctx)
    if (on > now) throw new ActionError('That day hasn’t come yet.')
    const date = kind === 'week' ? periodStart(on, 'week', (await getRoutinePrefs()).weekStart) : on
    const answers = patch.answers?.filter(a => a.answer.trim())
    const what = { ...patch, ...(answers ? { answers } : {}) }, id = journalId(date, kind), was = await ctx.get('journal', id)
    if (!was && !isWritten({ mood: null, energy: null, answers: [], body: '', ...what })) return { summary: 'Nothing to save' }
    const entry = was ? await ctx.update('journal', id, what) : await ctx.create('journal', { date, kind, ...what }, id)
    return { result: { id: entry.id }, summary: 'Saved the journal' }
  },
})
