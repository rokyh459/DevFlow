/** Files on their way to a download: what each is called, and how to get what is in it when its turn comes. */

export type Content = string | Uint8Array | Blob
export interface OutFile {
  /** With the folders it is in: `Relay/notes/Plan.md`. */
  path: string
  read: () => Content | Promise<Content>
  type?: string
  /** In bytes, when it is known before it is read. */
  size?: number
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i
/** A name every system takes for a file or folder, still readable: only what Windows, macOS or Linux refuse is replaced. */
export function safeName(name: string, fallback = 'Untitled'): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>:"/\\|?*]/g, '-').replace(/\s+/g, ' ').trim()
  const [, stem, ext] = /^(.*?)(\.[A-Za-z0-9]{1,8}(?:\.svg)?)?$/.exec(clean)!
  const short = [...stem].slice(0, 100).join('').replace(/[. ]+$/, '')
  const out = `${short}${ext ?? ''}`
  return !short && !ext ? fallback : RESERVED.test(out) ? `_${out}` : out
}

export const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Collects files, giving a second one of the same name a number: "Plan.md", "Plan (2).md". */
export class Bundle {
  readonly files: OutFile[] = []
  private taken = new Set<string>()

  /** `dir` is '' or ends with a slash. Returns the path the file got. */
  add(dir: string, name: string, read: OutFile['read'], type?: string, size?: number): string {
    const path = this.free(dir, name)
    this.files.push({ path, read, type, size })
    return path
  }
  /** A folder of its own, also when another has the same name. */
  folder(dir: string, name: string): string { return `${this.free(dir, safeName(name).replace(/\.+$/, ''))}/` }

  private free(dir: string, name: string) {
    const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
    let path = dir + name
    // Windows and macOS don't tell "plan" from "Plan".
    for (let n = 2; this.taken.has(path.toLowerCase()); n++) path = `${dir}${stem} (${n})${ext}`
    this.taken.add(path.toLowerCase())
    return path
  }
}
