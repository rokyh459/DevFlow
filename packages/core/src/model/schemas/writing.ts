import { z } from 'zod'
import { record, ref, NOTE_KIND, isoDate, googleRefSchema, DOC_TEMPLATE, DOC_FORMAT } from './base'

/** A folder of a project's notes and docs. Folders hold folders; notes and docs are listed on their own tabs, in the same folders. */
export const folderSchema = record({
  projectId: ref,
  parentId: ref.nullable().default(null).describe('The folder it is in; null: at the top of the project'),
  name: z.string().trim().min(1).max(120),
  order: z.number().default(0),
})

const folderRef = ref.nullable().default(null).describe('The folder it is in (a folder of the same project); null: at the top')

export const noteSchema = record({
  projectId: ref.nullable().default(null).describe('null: in Unsorted, outside any project'),
  folderId: folderRef,
  taskId: ref.nullable().default(null),
  title: z.string().default(''),
  kind: z.enum(NOTE_KIND).default('note'),
  pinned: z.boolean().default(false),
  body: z.string().default('').describe('Markdown'),
  doneAt: isoDate.nullable().default(null).describe('For a handoff: when it was picked up and finished. Managed by handoff_done'),
  google: z.array(googleRefSchema).default([]).describe('The Gmail conversation or Calendar event the note is about'),
})

export const docSchema = record({
  projectId: ref.nullable().default(null).describe('null: in Unsorted, outside any project'),
  folderId: folderRef,
  title: z.string().trim().min(1),
  description: z.string().trim().max(300).optional().describe('One sentence under the title: what the doc is for'),
  template: z.enum(DOC_TEMPLATE).default('blank'),
  format: z.enum(DOC_FORMAT).default('md'),
  order: z.number().default(0),
  file: z.object({
    name: z.string(), mime: z.string(), size: z.number(),
    /** Where the contents are kept: the GitHub backup repo (the default), the person's Google Drive or their Google Photos. */
    store: z.enum(['github', 'drive', 'photos']).optional(),
    driveId: z.string().optional(),
    photosId: z.string().optional(),
    /** A file that was already in the person's Drive, linked rather than copied: DevFlow never holds its contents, and removing the doc leaves the file. */
    linked: z.boolean().optional(),
    /** Written in DevFlow, then moved to Drive: the format it gets back, with its text, when it is moved back. */
    written: z.enum(['md', 'page']).optional(),
    /** Put in from inside a doc or a note, where it is shown: it isn't listed among the docs by itself. */
    embed: z.boolean().optional(),
    /** Put in a folder (or a project's top) by hand: listed among the docs there, even while a text shows it. */
    listed: z.boolean().optional(),
  }).nullable().default(null)
    .describe('For format "file": the attachment. Managed by DevFlow'),
  source: z.object({
    folder: ref.nullable().describe('The DevFlow folder that listens, and this doc with it; null: the doc listens by itself'),
    path: z.string().min(1).describe('Its path in that folder on the computer, or the name of its own file'),
  }).nullable().optional().describe('The file on the person’s computers it is kept in step with. Where that is, each computer knows for itself. Managed by DevFlow'),
  from: z.enum(['photos', 'docs']).optional().describe('Where a copy came from: "photos" (Google Photos) or "docs" (copied from Google Docs). Left out: written or uploaded in DevFlow'),
  body: z.string().default('').describe('Markdown with DevFlow\'s blocks (md, see guide "docs"), or a whole web page with its own CSS and JavaScript (page, built with the DevFlow kit, see guide "pages")'),
})

export const snippetSchema = record({
  title: z.string().trim().min(1),
  language: z.string().default('text'),
  tags: z.array(z.string()).default([]),
  projectId: ref.nullable().default(null),
  body: z.string().default('').describe('The code'),
})
