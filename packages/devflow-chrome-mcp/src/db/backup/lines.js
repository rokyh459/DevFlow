import { createReadStream } from 'node:fs'

/** The file line by line where a line matters, as bytes (latin1). `keep(line)` false leaves a line out. Rows can be one enormous line: those go through in pieces. */
export async function* lines(file, keep) {
  let rest = '', inside = false
  for await (const chunk of createReadStream(file, { encoding: 'latin1', highWaterMark: 1 << 20 })) {
    let text = rest + chunk, out = ''
    rest = ''
    if (inside) {
      const end = text.indexOf('\n')
      if (end < 0) { yield Buffer.from(text, 'latin1'); continue }
      out = text.slice(0, end + 1); text = text.slice(end + 1); inside = false
    }
    const last = text.lastIndexOf('\n') + 1
    out += text.slice(0, last).replace(/^.*\n/gm, line => (line.length > 2000 || keep(line) ? line : ''))
    rest = text.slice(last)
    if (rest.length > 4096) { out += rest; rest = ''; inside = true }
    if (out) yield Buffer.from(out, 'latin1')
  }
  if (rest && (inside || keep(rest))) yield Buffer.from(rest, 'latin1')
}

/** The marks newer dump tools put around a file, which older clients don't know. */
export const MARKS = /^\\(un)?restrict |^\/\*M?!999999\\- /
export const isUnknownMark = error => /invalid command \\(un)?restrict|unknown command '\\\\?-'/i.test(error.message)
