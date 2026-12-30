import { z } from 'zod'
import { ActionError } from '../../actions/registry'
import * as api from '../api'
import { define, text } from './define'

/* ── Slides ── */

const newSlides = z.array(z.object({ title: z.string().trim().min(1), body: z.string().optional().describe('One point per line') }).strict())
const slideList = (s: api.NewSlide[]) => s.map((x, n) => `${n + 1}. ${x.title}${x.body ? `\n${x.body.split('\n').map(l => `   ${l}`).join('\n')}` : ''}`).join('\n')
async function slideBox(presentationId: string, boxId: string) {
  const p = await api.slidesRead(presentationId)
  const slide = p.slides.find(s => s.boxes.some(b => b.id === boxId)), box = slide?.boxes.find(b => b.id === boxId)
  if (!slide || !box) throw new ActionError(`There is no box ${boxId} in “${p.title}”. slides_read gives the ids.`, 'not_found')
  if (box.kind === 'table' || box.kind === 'image') throw new ActionError(`That is a ${box.kind}, not a text box. slides.replace changes words in a table.`)
  return { title: p.title, slide, box }
}
define({
  name: 'slides.create', service: 'docs', title: 'Make a Google Slides presentation',
  description: 'Make a Google Slides presentation, optionally with slides in it.',
  input: z.object({ title: z.string().trim().min(1), slides: newSlides.optional() }).strict(),
  preview: i => ({ title: `Make the presentation “${i.title}”`, details: i.slides?.length ? text('Slides', slideList(i.slides)) : [] }),
  async run(i) { const p = await api.slidesCreate(i.title, i.slides); return { result: { presentationId: p.id, url: p.url }, summary: `Made the presentation “${i.title}”` } },
})
define({
  name: 'slides.add', service: 'docs', title: 'Add slides to a presentation',
  description: 'Add slides (a title, and text under it) to a Google Slides presentation, at the end or after a slide.',
  input: z.object({ presentationId: z.string(), slides: newSlides.min(1), after: z.number().int().min(0).optional().describe('The number of the slide they come after; 0 puts them first') }).strict(),
  async preview(i) { const p = await api.slidesRead(i.presentationId); return { title: `Add ${i.slides.length} slide${i.slides.length === 1 ? '' : 's'} to “${p.title}”${i.after === undefined ? '' : i.after ? ` after slide ${i.after}` : ' at the start'}`, details: text('Slides', slideList(i.slides)) } },
  async run(i) { const ids = await api.slidesAdd(i.presentationId, i.slides, i.after); return { result: { presentationId: i.presentationId, slideIds: ids }, summary: `Added ${ids.length} slide${ids.length === 1 ? '' : 's'} to a presentation` } },
})
define({
  name: 'slides.write', service: 'docs', title: 'Change a text box on a slide',
  description: 'Replace all the text of one box on a slide (its id from slides_read). Mixed formatting inside the box is lost; for a few words use slides.replace.',
  input: z.object({ presentationId: z.string(), boxId: z.string(), text: z.string() }).strict(),
  async preview(i) { const { title, slide, box } = await slideBox(i.presentationId, i.boxId); return { title: `Change the ${box.kind} on slide ${slide.number} of “${title}”`, details: [{ label: 'Now', text: box.text || '(empty)' }, { label: 'After', text: i.text || '(empty)' }] } },
  async run(i) { const { title, slide, box } = await slideBox(i.presentationId, i.boxId); await api.slidesWrite(i.presentationId, box, i.text); return { result: { presentationId: i.presentationId, boxId: i.boxId }, summary: `Changed slide ${slide.number} of “${title}”` } },
})
define({
  name: 'slides.replace', service: 'docs', title: 'Replace text in a presentation',
  description: 'Replace every exact match of some text on all slides, keeping its formatting.',
  input: z.object({ presentationId: z.string(), find: z.string().min(1), replace: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.presentationId); return { title: `Replace text in “${f.name}”`, details: [{ label: 'Find', text: i.find }, { label: 'Replace with', text: i.replace || '(nothing)' }] } },
  async run(i) { const n = await api.slidesReplace(i.presentationId, i.find, i.replace); return { result: { replaced: n }, summary: `Replaced ${n} match${n === 1 ? '' : 'es'} in a presentation` } },
})
define({
  name: 'slides.delete', service: 'docs', title: 'Delete a slide',
  description: 'Delete one slide (its id from slides_read). Always asks.',
  input: z.object({ presentationId: z.string(), slideId: z.string() }).strict(),
  always: () => true,
  async preview(i) {
    const p = await api.slidesRead(i.presentationId), s = p.slides.find(x => x.id === i.slideId)
    if (!s) throw new ActionError(`There is no slide ${i.slideId} in “${p.title}”. slides_read gives the ids.`, 'not_found')
    return { title: `Delete slide ${s.number} of “${p.title}”`, details: text('What it says', s.boxes.map(b => b.text).filter(Boolean).join('\n')) }
  },
  async run(i) { await api.slidesDelete(i.presentationId, i.slideId); return { result: { deleted: i.slideId }, summary: 'Deleted a slide from a presentation' } },
})
