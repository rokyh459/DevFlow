import { openOffscreen } from '../drawing/offscreen'
import { z } from 'zod'
import { db } from '../database/db'
import { emitChange } from '../events'
import { newId } from '../model/ids'
import { bytesToBase64 } from '../b64'
import { base64ToBytes } from '../github/bytes'

/*
 * The sounds a popup can make. "system" leaves it to the system's own notification sound; the built-in ones are
 * DevFlow's, made here from a few tones (no audio files); "custom:<id>" is a file the person added, cut to the part
 * they picked, kept in the backup with everything else. All are played by the page that asks or, from the service
 * worker, by an offscreen document (a service worker can't play audio).
 */

export const SOUND_NAMES = ['system', 'chime', 'ping', 'pop', 'bell', 'soft'] as const
export type SoundName = typeof SOUND_NAMES[number]
export type CustomSoundId = `custom:${string}`
export type SoundId = SoundName | CustomSoundId
export const SOUND_LABEL: Record<SoundName, string> = { system: 'Your system’s', chime: 'Chime', ping: 'Ping', pop: 'Pop', bell: 'Bell', soft: 'Soft' }
export const CUSTOM_SOUND = /^custom:[\w-]{1,40}$/
export const isCustom = (id: string): id is CustomSoundId => CUSTOM_SOUND.test(id)

export const SOUND_EXTS = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'webm'] as const

/** A sound of the person's own: what it's called, the part of its file that plays, and how loud. The file is apart. */
export interface CustomSound {
  id: string
  name: string
  /** The file's type and extension, as it was added. */
  mime: string
  ext: string
  /** Seconds into the file. */
  start: number
  end: number
  /** 0 to 1. */
  volume: number
  duration: number
  updatedAt: string
}
const metaSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/), name: z.string().min(1).max(60), mime: z.string().max(60), ext: z.enum(SOUND_EXTS),
  start: z.number().min(0), end: z.number().positive(), volume: z.number().min(0).max(1), duration: z.number().positive(), updatedAt: z.string(),
})
/** The longest part that can play: a notification, not a song. */
export const MAX_CLIP = 8
/** The largest file that can be added. */
export const MAX_FILE = 10 * 1024 * 1024

/*
 * Kept in two places: what describes it, and the file itself as base64 (the way the backup sends files). In the backup
 * they are sounds/<id>.json and sounds/<id>.<ext>, so a sound added on one computer plays on every other.
 */
const META = 'notify:sound:', DATA = 'notify:sounddata:'
export const customSounds = async (): Promise<CustomSound[]> => {
  const [metas, data] = await Promise.all([db.kv.where('key').startsWith(META).toArray(), db.kv.where('key').startsWith(DATA).primaryKeys()])
  const have = new Set(data.map(k => String(k).slice(DATA.length)))
  return metas.map(r => r.value as CustomSound).filter(s => have.has(s.id)).sort((a, b) => a.name.localeCompare(b.name))
}
export const getCustomSound = async (id: CustomSoundId | string) => (await db.kv.get(META + id.replace(/^custom:/, '')))?.value as CustomSound | undefined
export const soundData = async (id: string) => (await db.kv.get(DATA + id))?.value as string | undefined
export const soundBlob = async (s: CustomSound) => { const d = await soundData(s.id); return d ? new Blob([base64ToBytes(d)], { type: s.mime }) : null }

export async function saveCustomSound(s: CustomSound, file?: Blob) {
  const data = file ? bytesToBase64(new Uint8Array(await file.arrayBuffer())) : null
  await db.transaction('rw', db.kv, async () => {
    await db.kv.put({ key: META + s.id, value: s })
    if (data) await db.kv.put({ key: DATA + s.id, value: data })
  })
  emitChange('sounds')
}
export async function deleteCustomSound(id: string) {
  await db.kv.bulkDelete([META + id, DATA + id])
  emitChange('sounds')
}

const MIME_EXT: Record<string, typeof SOUND_EXTS[number]> = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/webm': 'webm',
}
/** The extension a file is kept under: from its type, else its name. */
export function extOf(file: { type: string; name?: string }) {
  const byName = file.name?.split('.').pop()?.toLowerCase()
  return MIME_EXT[file.type] ?? ((SOUND_EXTS as readonly string[]).includes(byName ?? '') ? byName as typeof SOUND_EXTS[number] : 'mp3')
}

/* ── Many at once ── */
/** Whether a file from a folder is a sound: by its type, else its name. Hidden files (macOS leaves "._name.mp3") are not. */
export const isSoundFile = (f: { type: string; name: string }) =>
  !f.name.startsWith('.') && (f.type.startsWith('audio/') || (SOUND_EXTS as readonly string[]).includes(f.name.split('.').pop()!.toLowerCase()))
export const soundNameOf = (file: string) => file.replace(/\.[^.]+$/, '').trim().slice(0, 40).trim() || 'My sound'

export interface SoundImport { added: CustomSound[]; /** Here already, the very same file. */ same: number; failed: { name: string; why: string }[] }

/** How long a file plays. Not through `decode`, which keeps what it decoded: a folder of files would fill the memory. */
const lengthOf = async (file: Blob) => (await (await audioContext()).decodeAudioData(await file.arrayBuffer())).duration

/**
 * Adds files one after another, each under its file's name, playing from its beginning for as long as a sound can.
 * A file that can't be added doesn't stop the others. Stopped by `signal`, what was added stays.
 */
export async function importSounds(files: File[], { signal, onStep, length = lengthOf }: { signal?: AbortSignal; onStep?: (done: number, name: string) => void; length?: (f: Blob) => Promise<number> } = {}): Promise<SoundImport> {
  const out: SoundImport = { added: [], same: 0, failed: [] }
  const have = await customSounds()
  for (const [i, file] of files.entries()) {
    if (signal?.aborted) break
    onStep?.(i, file.name)
    const fail = (why: string) => out.failed.push({ name: file.name, why })
    if (file.size > MAX_FILE) { fail('Over 10 MB'); continue }
    let duration: number
    try { duration = await length(file) } catch { fail('Can’t be played'); continue }
    if (!(duration > 0)) { fail('Has no sound in it'); continue }
    try {
      const name = soundNameOf(file.name), alike = have.filter(s => s.name === name && Math.abs(s.duration - duration) < 0.01)
      if (alike.length) {
        const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()))
        if ((await Promise.all(alike.map(s => soundData(s.id)))).includes(data)) { out.same++; continue }
      }
      if (signal?.aborted) break
      const s: CustomSound = { id: newId(), name, mime: (file.type || 'audio/mpeg').slice(0, 60), ext: extOf(file), start: 0, end: Math.min(duration, MAX_CLIP), volume: 0.8, duration, updatedAt: new Date().toISOString() }
      await saveCustomSound(s, file)
      have.push(s)
      out.added.push(s)
    } catch (e) { fail((e as Error).name === 'QuotaExceededError' ? 'No room left on this computer' : 'Couldn’t be saved') }
  }
  return out
}

/* ── In the backup ── */
export const SOUND_META = /^sounds\/([\w-]{1,40})\.json$/
export const SOUND_FILE = new RegExp(`^sounds\\/([\\w-]{1,40})\\.(${SOUND_EXTS.join('|')})$`)

/** Every sound as files for the backup: its description, and its file (binary, as base64). */
export async function soundFiles(): Promise<{ path: string; content: string; binary?: boolean }[]> {
  const out: { path: string; content: string; binary?: boolean }[] = []
  for (const s of await customSounds()) {
    const data = await soundData(s.id)
    if (!data) continue
    out.push({ path: `sounds/${s.id}.json`, content: `${JSON.stringify(s, null, 2)}\n` })
    out.push({ path: `sounds/${s.id}.${s.ext}`, content: data, binary: true })
  }
  return out
}
/** A sound's description from the backup; false when it can't be read. Inside the backup's transaction. */
export async function takeSoundMeta(text: string) {
  try {
    const m = metaSchema.safeParse(JSON.parse(text))
    if (!m.success) return false
    await db.kv.put({ key: META + m.data.id, value: m.data })
    return true
  } catch { return false }
}
export const takeSoundData = (id: string, base64: string) => db.kv.put({ key: DATA + id, value: base64 })
export const dropSound = (id: string) => db.kv.bulkDelete([META + id, DATA + id])

/** One tone: when it starts (s), how long it rings (s), its pitch (Hz) and, for a slide, where the pitch ends. */
interface Tone { at: number; dur: number; freq: number; to?: number; type?: OscillatorType; gain?: number }

const TONES: Record<Exclude<SoundName, 'system'>, Tone[]> = {
  chime: [{ at: 0, dur: 0.45, freq: 659.25 }, { at: 0.12, dur: 0.6, freq: 987.77 }],
  ping: [{ at: 0, dur: 0.35, freq: 1318.5 }, { at: 0, dur: 0.2, freq: 2637, gain: 0.15 }],
  pop: [{ at: 0, dur: 0.12, freq: 620, to: 240 }],
  bell: [{ at: 0, dur: 1.1, freq: 880, type: 'triangle' }, { at: 0, dur: 0.7, freq: 1760, gain: 0.25 }, { at: 0, dur: 0.45, freq: 2640, gain: 0.1 }],
  soft: [{ at: 0, dur: 0.3, freq: 523.25, gain: 0.6 }, { at: 0.14, dur: 0.3, freq: 659.25, gain: 0.6 }, { at: 0.28, dur: 0.5, freq: 783.99, gain: 0.6 }],
}

let ctx: AudioContext | null = null
export async function audioContext() {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  return ctx
}

/** The file, decoded once per file. */
const decoded = new WeakMap<Blob, Promise<AudioBuffer>>()
export async function decode(file: Blob) {
  let p = decoded.get(file)
  if (!p) {
    p = file.arrayBuffer().then(async b => (await audioContext()).decodeAudioData(b))
    decoded.set(file, p)
    p.catch(() => decoded.delete(file))
  }
  return p
}

/** A sound of one's own, decoded once per version of it. */
const decodedSounds = new Map<string, Promise<AudioBuffer>>()
export function decodeSound(s: CustomSound) {
  const key = `${s.id}:${s.updatedAt}`
  let p = decodedSounds.get(key)
  if (!p) {
    p = soundData(s.id).then(async d => {
      if (!d) throw new Error('The sound’s file isn’t here yet.')
      return (await audioContext()).decodeAudioData(base64ToBytes(d).buffer as ArrayBuffer)
    })
    decodedSounds.set(key, p)
    p.catch(() => decodedSounds.delete(key))
  }
  return p
}

/** Plays part of a decoded file, fading in and out so it never clicks. Returns a way to stop it early. */
export function playClip(c: AudioContext, buffer: AudioBuffer, start: number, end: number, volume: number) {
  const len = Math.max(0.05, Math.min(end, buffer.duration) - start)
  const src = c.createBufferSource(), amp = c.createGain()
  src.buffer = buffer
  const t = c.currentTime + 0.02, fade = Math.min(0.03, len / 4)
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(volume, t + fade)
  amp.gain.setValueAtTime(volume, t + len - fade)
  amp.gain.linearRampToValueAtTime(0, t + len)
  src.connect(amp).connect(c.destination)
  src.start(t, start, len)
  return { startedAt: t, stop: () => { try { src.stop() } catch { /* already over */ } } }
}

/**
 * The sound playing now, and how long it has left: the next sound cuts it off, so trying several in a row doesn't
 * pile them up. Its id is what a play button shows as playing, and pressing that button again stops it.
 */
let playing: { id: SoundId; stop: () => void; timer: ReturnType<typeof setTimeout> } | null = null
const listeners = new Set<() => void>()
const setPlaying = (next: typeof playing) => { playing = next; listeners.forEach(l => l()) }
/** Which sound is playing on this page, if any. */
export const nowPlaying = (): SoundId | null => playing?.id ?? null
/** Told when a sound starts or stops. */
export const onPlaying = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
/** Stop the sound playing now. */
export const stopSound = () => { if (!playing) return; playing.stop(); clearTimeout(playing.timer); setPlaying(null) }
const started = (id: SoundId, stop: () => void, seconds: number) => {
  const timer = setTimeout(() => { if (playing?.timer === timer) setPlaying(null) }, seconds * 1000 + 60)
  setPlaying({ id, stop, timer })
}

/** Plays a sound here; "system" makes none (the popup does), and a file that's gone makes none either. */
export async function playSound(id: SoundId) {
  if (id === 'system' || typeof AudioContext === 'undefined') return
  const c = await audioContext()
  stopSound()
  if (isCustom(id)) {
    const s = await getCustomSound(id)
    if (!s) return
    const buffer = await decodeSound(s)
    stopSound()
    const clip = playClip(c, buffer, s.start, s.end, s.volume)
    started(id, clip.stop, Math.max(0.05, Math.min(s.end, buffer.duration) - s.start))
    return
  }
  const start = c.currentTime + 0.02
  const tones = TONES[id as Exclude<SoundName, 'system'>] ?? []
  const oscs: OscillatorNode[] = []
  for (const t of tones) {
    const osc = c.createOscillator(), amp = c.createGain()
    osc.type = t.type ?? 'sine'
    osc.frequency.setValueAtTime(t.freq, start + t.at)
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, start + t.at + t.dur)
    const peak = 0.22 * (t.gain ?? 1)
    amp.gain.setValueAtTime(0.0001, start + t.at)
    amp.gain.exponentialRampToValueAtTime(peak, start + t.at + 0.012)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + t.at + t.dur)
    osc.connect(amp).connect(c.destination)
    osc.start(start + t.at)
    osc.stop(start + t.at + t.dur + 0.05)
    oscs.push(osc)
  }
  started(id, () => oscs.forEach(o => { try { o.stop() } catch { /* already over */ } }), Math.max(0, ...tones.map(t => t.at + t.dur)) + 0.07)
}

/** Play it, or stop it if it is the one playing: what a play button does. */
export const toggleSound = (id: SoundId) => (nowPlaying() === id ? stopSound() : void playSound(id))

/** Whether DevFlow plays this one itself (and the popup stays silent): not the system's, and not a file that's gone. */
export const playsOwn = async (id: SoundId) => id !== 'system' && (!isCustom(id) || (!!(await getCustomSound(id)) && !!(await soundData(id.slice(7)))))

export const PLAY_SOUND = 'devflow:play-sound'

/** From anywhere: in a page it plays there; in the service worker, through the offscreen document. */
export async function soundForPopup(id: SoundId) {
  if (id === 'system') return
  if (typeof chrome === 'undefined' || !chrome.offscreen) return playSound(id)
  await openOffscreen().catch(() => {})
  await chrome.runtime.sendMessage({ type: PLAY_SOUND, name: id }).catch(() => {})
}
