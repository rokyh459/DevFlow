import { Marked } from 'marked'
import { type Node, blocks, para } from './read'
import { asNote } from './plain'
import { docToMarkdown } from './write'

const noteMarked = new Marked({ gfm: true, breaks: true })
export const noteToDoc = (source: string): Node => asNote(() => {
  const content = blocks(noteMarked.lexer(source.replace(/\r\n?/g, '\n')))
  return { type: 'doc', content: content.length ? content : [para()] }
})
export const docToNote = (doc: Node): string => asNote(() => docToMarkdown(doc).trim())
