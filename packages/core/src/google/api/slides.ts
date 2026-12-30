import { call } from './call'

/* ── Slides ── */

const SLIDES = 'https://slides.googleapis.com/v1/presentations'
interface SlideElement { objectId: string; shape?: { shapeType?: string; placeholder?: { type?: string }; text?: SlideText }; table?: { tableRows?: { tableCells?: { text?: SlideText }[] }[] }; elementGroup?: { children?: SlideElement[] }; image?: object }
interface SlideText { textElements?: { textRun?: { content?: string }; autoText?: { content?: string } }[] }
interface SlidePage { objectId: string; pageElements?: SlideElement[]; slideProperties?: { notesPage?: { notesProperties?: { speakerNotesObjectId?: string }; pageElements?: SlideElement[] } } }
const slideText = (t?: SlideText) => (t?.textElements ?? []).map(e => e.textRun?.content ?? e.autoText?.content ?? '').join('').replace(/\v/g, '\n').replace(/\n$/, '')
export interface SlideBox { id: string; kind: string; text: string }
export interface Slide { id: string; number: number; boxes: SlideBox[]; notes?: string }
export async function slidesRead(id: string): Promise<{ title: string; slides: Slide[] }> {
  const p = await call<{ title?: string; slides?: SlidePage[] }>('docs', `${SLIDES}/${id}`)
  const boxes = (els: SlideElement[] = []): SlideBox[] => els.flatMap(e =>
    e.elementGroup ? boxes(e.elementGroup.children)
      : e.table ? [{ id: e.objectId, kind: 'table', text: (e.table.tableRows ?? []).map(r => (r.tableCells ?? []).map(c => slideText(c.text)).join(' | ')).join('\n') }]
        : e.shape && (e.shape.text || e.shape.placeholder) ? [{ id: e.objectId, kind: (e.shape.placeholder?.type ?? 'text').toLowerCase(), text: slideText(e.shape.text) }]
          : e.image ? [{ id: e.objectId, kind: 'image', text: '' }] : [])
  return {
    title: p.title ?? '',
    slides: (p.slides ?? []).map((s, i) => {
      const notes = s.slideProperties?.notesPage, said = boxes(notes?.pageElements).find(b => b.id === notes?.notesProperties?.speakerNotesObjectId)?.text
      return { id: s.objectId, number: i + 1, boxes: boxes(s.pageElements), ...(said ? { notes: said } : {}) }
    }),
  }
}
interface Changed { replies?: { replaceAllText?: { occurrencesChanged?: number } }[] }
const slidesChange = (id: string, requests: object[]) => call<Changed>('docs', `${SLIDES}/${id}:batchUpdate`, { method: 'POST', json: { requests } })
export interface NewSlide { title: string; body?: string }
/** Slides with a title and, when there is a body, a text under it, in the presentation's own layouts. */
export async function slidesAdd(id: string, slides: NewSlide[], at?: number) {
  const made = slides.map(s => ({ ...s, id: `devflow_${crypto.randomUUID().replace(/-/g, '')}` }))
  await slidesChange(id, made.flatMap((s, i) => [
    { createSlide: {
      objectId: s.id, ...(at === undefined ? {} : { insertionIndex: at + i }), slideLayoutReference: { predefinedLayout: s.body ? 'TITLE_AND_BODY' : 'TITLE_ONLY' },
      placeholderIdMappings: [{ layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: `${s.id}_t` }, ...(s.body ? [{ layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: `${s.id}_b` }] : [])],
    } },
    { insertText: { objectId: `${s.id}_t`, text: s.title } }, ...(s.body ? [{ insertText: { objectId: `${s.id}_b`, text: s.body } }] : []),
  ]))
  return made.map(s => s.id)
}
export async function slidesCreate(title: string, slides: NewSlide[] = []) {
  const p = await call<{ presentationId: string; slides?: SlidePage[] }>('docs', SLIDES, { method: 'POST', json: { title } })
  if (slides.length) {
    await slidesAdd(p.presentationId, slides)
    // Google starts a presentation with an empty slide.
    if (p.slides?.[0]) await slidesChange(p.presentationId, [{ deleteObject: { objectId: p.slides[0].objectId } }])
  }
  return { id: p.presentationId, url: `https://docs.google.com/presentation/d/${p.presentationId}/edit` }
}
export async function slidesReplace(id: string, find: string, replace: string): Promise<number> {
  const r = await slidesChange(id, [{ replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: replace } }])
  return r.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0
}
/** Google refuses to delete the text of a box that has none. */
export const slidesWrite = (id: string, box: SlideBox, text: string) =>
  slidesChange(id, [...(box.text ? [{ deleteText: { objectId: box.id, textRange: { type: 'ALL' } } }] : []), ...(text ? [{ insertText: { objectId: box.id, text } }] : [])])
export const slidesDelete = (id: string, slideId: string) => slidesChange(id, [{ deleteObject: { objectId: slideId } }])
