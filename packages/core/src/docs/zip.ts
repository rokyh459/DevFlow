/*
 * Files in a zip, read and changed with what the browser has built in. JSZip does more, but the background worker loads all its
 * code at every start, and only needs the text in Office files. Entries that aren't changed are copied as they are.
 */

interface Entry { name: Uint8Array; method: number; time: number; crc: number; size: number; packed: Uint8Array }
const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50, UTF8 = 0x800, DEFLATE = 8
/** 1 January 1980, midnight: the first moment a zip can say. */
const FIRST_DAY = 0x210000

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
const crcOf = (bytes: Uint8Array) => { let c = -1; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0 }
const through = async (bytes: Uint8Array, by: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(by)).arrayBuffer())
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

export class Zip {
  private constructor(private entries: Map<string, Entry>) {}

  /** Throws when the bytes aren't a whole zip, or are one with a password. */
  static open(bytes: Uint8Array) {
    const view = viewOf(bytes), entries = new Map<string, Entry>()
    // The list of files is at the end, before a comment of at most 64 KB.
    let end = bytes.length - 22
    const last = Math.max(0, end - 0xffff)
    while (end >= last && view.getUint32(end, true) !== EOCD) end--
    if (end < last) throw new Error('Not a zip file')
    const length = view.getUint32(end + 12, true)
    let at = end - length
    // What was put before the zip moves every place in it.
    const before = at - view.getUint32(end + 16, true)
    for (let left = view.getUint16(end + 10, true); left > 0; left--) {
      if (view.getUint32(at, true) !== CENTRAL) throw new Error('The zip’s list of files is damaged')
      const method = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true), named = view.getUint16(at + 28, true), local = before + view.getUint32(at + 42, true)
      if (view.getUint16(at + 8, true) & 1 || (method !== 0 && method !== DEFLATE)) throw new Error('This kind of zip can’t be read')
      if (view.getUint32(local, true) !== LOCAL) throw new Error('A file in the zip is damaged')
      const name = bytes.subarray(at + 46, at + 46 + named), from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (from + packed > bytes.length) throw new Error('The zip isn’t whole')
      const [time, crc, size] = [12, 16, 24].map(place => view.getUint32(at + place, true))
      entries.set(new TextDecoder().decode(name), { name, method, time, crc, size, packed: bytes.subarray(from, from + packed) })
      at += 46 + named + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
    return new Zip(entries)
  }

  has(path: string) { return this.entries.has(path) }

  /** Null when there is no such file. */
  async text(path: string) {
    const e = this.entries.get(path)
    return e ? new TextDecoder().decode(e.method === DEFLATE ? await through(e.packed, new DecompressionStream('deflate-raw')) : e.packed) : null
  }

  async write(path: string, text: string) {
    const bytes = new TextEncoder().encode(text), was = this.entries.get(path)
    const packed = await through(bytes, new CompressionStream('deflate-raw'))
    this.entries.set(path, { name: was?.name ?? new TextEncoder().encode(path), method: DEFLATE, time: was?.time ?? FIRST_DAY, crc: crcOf(bytes), size: bytes.length, packed })
  }

  remove(path: string) { this.entries.delete(path) }

  bytes() {
    const files = [...this.entries.values()], places: number[] = []
    const out = new Uint8Array(files.reduce((n, e) => n + 76 + 2 * e.name.length + e.packed.length, 22)), view = viewOf(out)
    let at = 0
    // What the two headers of a file have in common, from the version it needs to the length of its name.
    const common = (e: Entry, from: number) => {
      const shorts = [20, UTF8, e.method], longs = [e.time, e.crc, e.packed.length, e.size]
      shorts.forEach((v, i) => view.setUint16(from + 2 * i, v, true)); longs.forEach((v, i) => view.setUint32(from + 6 + 4 * i, v, true)); view.setUint16(from + 22, e.name.length, true)
    }
    for (const e of files) {
      places.push(at); view.setUint32(at, LOCAL, true); common(e, at + 4)
      out.set(e.name, at + 30); out.set(e.packed, at + 30 + e.name.length); at += 30 + e.name.length + e.packed.length
    }
    const list = at
    files.forEach((e, i) => {
      view.setUint32(at, CENTRAL, true); view.setUint16(at + 4, 20, true); common(e, at + 6)
      view.setUint32(at + 42, places[i], true); out.set(e.name, at + 46); at += 46 + e.name.length
    })
    view.setUint32(at, EOCD, true); view.setUint16(at + 8, files.length, true); view.setUint16(at + 10, files.length, true)
    view.setUint32(at + 12, at - list, true); view.setUint32(at + 16, list, true)
    return out
  }
}
