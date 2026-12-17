/**
 * Chrome native messaging framing: each message is a 32-bit length (native byte order, little-endian on
 * every platform Chrome ships) followed by that many bytes of UTF-8 JSON.
 */
export function encode(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length, 0)
  return Buffer.concat([header, body])
}

/** Feed it chunks from a stream; it calls onMessage for each complete message. */
export function createDecoder(onMessage) {
  let buffer = Buffer.alloc(0)
  return chunk => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE(0)
      if (buffer.length < 4 + length) break
      const body = buffer.subarray(4, 4 + length).toString('utf8')
      buffer = buffer.subarray(4 + length)
      try { onMessage(JSON.parse(body)) } catch { /* ignore a malformed message */ }
    }
  }
}

/** Newline-delimited JSON, used between the MCP server and the host over the local socket. */
export function lineReader(onMessage) {
  let pending = ''
  return chunk => {
    pending += chunk.toString('utf8')
    let i
    while ((i = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, i).trim()
      pending = pending.slice(i + 1)
      if (!line) continue
      try { onMessage(JSON.parse(line)) } catch { /* ignore */ }
    }
  }
}
export const line = message => `${JSON.stringify(message)}\n`

/** Chrome refuses a message over 1 MB from the helper; bigger ones go as parts the extension joins. */
export const MAX_TO_CHROME = 900_000
const PART_BYTES = 600_000 // 800 KB once base64
export function toParts(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8')
  if (body.length <= MAX_TO_CHROME) return [message]
  const count = Math.ceil(body.length / PART_BYTES)
  return Array.from({ length: count }, (_, index) => ({
    type: 'part', id: String(message.id), index, count, data: body.subarray(index * PART_BYTES, (index + 1) * PART_BYTES).toString('base64'),
  }))
}
