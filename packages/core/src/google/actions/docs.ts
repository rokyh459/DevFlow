import { z } from 'zod'
import { db } from '../../database/db'
import { ActionError } from '../../actions/registry'
import * as api from '../api'
import { isLive } from '../../model/plan'
import { define, text } from './define'

define({
  name: 'docs.create', service: 'docs', title: 'Make a Google Doc',
  description: 'Make a Google Doc, optionally with text in it.',
  input: z.object({ title: z.string().trim().min(1), text: z.string().optional() }).strict(),
  preview: i => ({ title: `Make the Google Doc “${i.title}”`, details: text('Text', i.text) }),
  async run(i) { const d = await api.docCreate(i.title, i.text); return { result: { documentId: d.id, url: d.url }, summary: `Made the Google Doc “${i.title}”` } },
})
define({
  name: 'docs.append', service: 'docs', title: 'Add text to a Google Doc',
  description: 'Add text at the end of a Google Doc.',
  input: z.object({ documentId: z.string(), text: z.string().min(1) }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Add text to “${f.name}”`, details: [{ label: 'Text', text: i.text }] } },
  async run(i) { await api.docAppend(i.documentId, i.text); return { result: { documentId: i.documentId }, summary: 'Added text to a Google Doc' } },
})
define({
  name: 'docs.replace', service: 'docs', title: 'Replace text in a Google Doc',
  description: 'Replace every exact match of some text in a Google Doc, keeping its formatting.',
  input: z.object({ documentId: z.string(), find: z.string().min(1), replace: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Replace text in “${f.name}”`, details: [{ label: 'Find', text: i.find }, { label: 'Replace with', text: i.replace || '(nothing)' }] } },
  async run(i) { const n = await api.docReplace(i.documentId, i.find, i.replace); return { result: { replaced: n }, summary: `Replaced ${n} match${n === 1 ? '' : 'es'} in a Google Doc` } },
})
define({
  name: 'docs.write', service: 'docs', title: 'Rewrite a Google Doc',
  description: 'Replace the whole text of a Google Doc with Markdown. Comments and formatting Markdown has no word for are lost (Google keeps the earlier version), so prefer docs.replace or docs.append for small changes.',
  input: z.object({ documentId: z.string(), markdown: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Replace everything in “${f.name}”`, details: [{ label: 'New text', text: i.markdown || '(nothing)', code: true }] } },
  async run(i) {
    const f = await api.driveGet('docs', i.documentId)
    if (f.mimeType !== api.DRIVE_TYPE.doc) throw new ActionError(`“${f.name}” isn’t a Google Doc.`)
    await api.driveReplace('docs', i.documentId, 'text/markdown', new TextEncoder().encode(i.markdown))
    return { result: { documentId: i.documentId }, summary: `Rewrote the Google Doc “${f.name}”` }
  },
})
define({
  name: 'docs.fromDevflow', service: 'docs', title: 'Copy a DevFlow doc to Google Docs',
  description: 'Make a Google Doc from a DevFlow doc (Markdown). Done again, it replaces the text of the same Google Doc, so comments and formatting added in Google are lost there.',
  input: z.object({ docId: z.string() }).strict(),
  async preview(i) { const { doc, there } = await devflowDoc(i.docId); return { title: there ? `Replace the text of the Google Doc “${there.name}” with “${doc.title}”` : `Make a Google Doc of “${doc.title}”`, details: [{ label: 'Text', text: doc.body.slice(0, 4000), code: true }] } },
  async run(i) {
    const { doc, there } = await devflowDoc(i.docId)
    const markdown = `# ${doc.title}\n\n${doc.description ? `${doc.description}\n\n` : ''}${doc.body}`
    const f = there
      ? await api.driveReplace('docs', there.id, 'text/markdown', new TextEncoder().encode(markdown))
      : await api.docFromMarkdown(doc.title, markdown, { devflowDoc: doc.id })
    return { result: { documentId: f.id, url: f.webViewLink, replaced: !!there }, summary: there ? `Updated the Google Doc “${f.name}”` : `Made the Google Doc “${f.name}”` }
  },
})
async function devflowDoc(id: string) {
  const doc = await db.docs.get(id)
  if (!doc || !isLive(doc)) throw new ActionError(`There is no doc ${id}.`, 'not_found')
  if (doc.format !== 'md') throw new ActionError('Only written docs (Markdown) can become a Google Doc.')
  const there = (await api.driveFindMarked('docs', 'devflowDoc', doc.id))[0]
  return { doc, there }
}
