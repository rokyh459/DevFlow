import { AppWindow, Database, File, FileArchive, FileAudio, FileCode, FileImage, FileJson, FileKey, FileSpreadsheet, FileText, FileType, FileVideo, Folder, Presentation, type LucideIcon } from 'lucide-react'
import type { Tone } from '@devflow/ui'

/** What a file in storage is, in words, with its icon: from its name, or from what the storage (or its first bytes) says when the name doesn't tell. */
export interface FileKind { label: string; icon: LucideIcon; tone?: Tone }
const kind = (icon: LucideIcon, tone: Tone | undefined, types: Record<string, string>) => Object.entries(types).flatMap(([names, label]) => names.split(' ').map(n => [n, { label, icon, tone }] as [string, FileKind]))
const BY_NAME = new Map<string, FileKind>([
  ...kind(FileImage, 'violet', { png: 'PNG image', 'jpg jpeg jfif': 'JPEG image', gif: 'GIF image', webp: 'WebP image', avif: 'AVIF image', svg: 'SVG image', ico: 'Icon', bmp: 'BMP image', 'tif tiff': 'TIFF image', 'heic heif': 'HEIC image', psd: 'Photoshop file', ai: 'Illustrator file', fig: 'Figma file' }),
  ...kind(FileVideo, 'violet', { 'mp4 m4v': 'MP4 video', mov: 'QuickTime video', webm: 'WebM video', mkv: 'MKV video', avi: 'AVI video', m3u8: 'Video playlist' }),
  ...kind(FileAudio, 'violet', { mp3: 'MP3 audio', wav: 'WAV audio', ogg: 'Ogg audio', 'm4a aac': 'AAC audio', flac: 'FLAC audio', opus: 'Opus audio' }),
  ...kind(FileText, 'red', { pdf: 'PDF document' }),
  ...kind(FileText, 'blue', { 'doc docx': 'Word document', odt: 'Text document', rtf: 'Rich text', pages: 'Pages document', epub: 'E-book' }),
  ...kind(FileSpreadsheet, 'green', { 'xls xlsx xlsm': 'Excel sheet', ods: 'Spreadsheet', csv: 'CSV table', tsv: 'TSV table', numbers: 'Numbers sheet', parquet: 'Parquet data' }),
  ...kind(Presentation, 'amber', { 'ppt pptx': 'PowerPoint', odp: 'Presentation', key: 'Keynote' }),
  ...kind(FileText, undefined, { txt: 'Text', 'md mdx markdown': 'Markdown', log: 'Log' }),
  ...kind(FileJson, 'amber', { 'json jsonl ndjson': 'JSON', geojson: 'GeoJSON', map: 'Source map', webmanifest: 'Web manifest' }),
  ...kind(FileCode, 'blue', { 'html htm': 'HTML page', css: 'CSS', 'js mjs cjs': 'JavaScript', jsx: 'JavaScript (JSX)', 'ts mts cts': 'TypeScript', tsx: 'TypeScript (TSX)', xml: 'XML', 'yml yaml': 'YAML', toml: 'TOML', 'ini conf env': 'Settings', py: 'Python', rb: 'Ruby', php: 'PHP', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift', c: 'C', cpp: 'C++', cs: 'C#', sh: 'Shell script', vue: 'Vue', wasm: 'WebAssembly' }),
  ...kind(FileArchive, 'amber', { zip: 'ZIP archive', 'gz tgz': 'Gzip archive', tar: 'TAR archive', '7z': '7-Zip archive', rar: 'RAR archive', bz2: 'Bzip2 archive', xz: 'XZ archive', zst: 'Zstandard archive' }),
  ...kind(FileType, undefined, { 'woff woff2': 'Web font', ttf: 'TrueType font', otf: 'OpenType font' }),
  ...kind(Database, 'green', { sql: 'SQL', 'sqlite sqlite3 db': 'SQLite database', dump: 'Database dump', rdb: 'Redis dump' }),
  ...kind(FileKey, undefined, { 'pem crt cer': 'Certificate', p12: 'Certificate' }),
  ...kind(AppWindow, undefined, { apk: 'Android app', ipa: 'iOS app', exe: 'Windows app', msi: 'Windows installer', dmg: 'macOS disk image', deb: 'Debian package', rpm: 'RPM package', appimage: 'Linux app' }),
])
const extension = (key: string) => /[^/]\.([a-z0-9]{1,11})$/i.exec(key)?.[1].toLowerCase()
export const kindByName = (key: string): FileKind | undefined => { const ext = extension(key); return ext ? BY_NAME.get(ext) : undefined }

const BY_TYPE: [RegExp, string][] = [[/^image\/svg/, 'svg'], [/^image\/(x-icon|vnd\.microsoft\.icon)/, 'ico'], [/^video\/quicktime/, 'mov'], [/^audio\/(mpeg|mp3)/, 'mp3'], [/^application\/pdf/, 'pdf'], [/wordprocessingml|msword/, 'docx'], [/spreadsheetml|ms-excel/, 'xlsx'], [/presentationml|ms-powerpoint/, 'pptx'],
  [/^text\/csv/, 'csv'], [/^text\/html/, 'html'], [/^text\/css/, 'css'], [/javascript/, 'js'], [/json/, 'json'], [/yaml/, 'yaml'], [/^text\/markdown/, 'md'], [/\bxml/, 'xml'], [/^text\/plain/, 'txt'], [/x-tar/, 'tar'], [/gzip/, 'gz'], [/zip/, 'zip'], [/^font\/|font-woff/, 'woff'], [/sqlite/, 'sqlite'], [/^application\/sql/, 'sql']]
export function kindByType(type: string | null | undefined): FileKind | undefined {
  if (!type || /octet-stream/.test(type)) return undefined
  const known = BY_TYPE.find(([r]) => r.test(type))?.[1] ?? /^(?:image|video|audio)\/(?:x-)?([\w]+)/.exec(type)?.[1]
  const found = known && BY_NAME.get(known)
  if (found) return found
  const group = /^(image|video|audio|text)\//.exec(type)?.[1]
  return group === 'image' ? { label: 'Image', icon: FileImage, tone: 'violet' } : group === 'video' ? { label: 'Video', icon: FileVideo, tone: 'violet' } : group === 'audio' ? { label: 'Audio', icon: FileAudio, tone: 'violet' } : group === 'text' ? { label: 'Text', icon: FileText } : { label: type.split(';')[0], icon: File }
}
export const FOLDER: FileKind = { label: 'Folder', icon: Folder, tone: 'accent' }
export const kindOfFile = (key: string, type?: string | null): FileKind => kindByName(key) ?? kindByType(type) ?? { label: extension(key) ? `${extension(key)!.toUpperCase()} file` : 'File', icon: File }
