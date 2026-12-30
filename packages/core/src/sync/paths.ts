import type { Doc } from '../model/schemas'

/* Of files.ts, what is needed without reading or writing a record: that needs a YAML parser. */

const encoder = new TextEncoder()

/** The id git gives a file, so local content can be compared with the repo without downloading it. */
export async function gitBlobSha(content: string | Uint8Array): Promise<string> {
  const body = typeof content === 'string' ? encoder.encode(content) : content
  const header = encoder.encode(`blob ${body.byteLength}\0`)
  const bytes = new Uint8Array(header.byteLength + body.byteLength)
  bytes.set(header)
  bytes.set(body, header.byteLength)
  const digest = await crypto.subtle.digest('SHA-1', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Where the contents of an attached file are in the backup. */
export const filePath = (doc: Doc) => {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(doc.file?.name ?? '')?.[1]?.toLowerCase() ?? 'bin'
  return `files/${doc.id}.${ext}`
}
