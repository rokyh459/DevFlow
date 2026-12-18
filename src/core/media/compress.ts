/*
 * Audio and video are made small before they're attached: every attached file is backed up to GitHub.
 * Re-encoded on this device with WebCodecs (mediabunny), much faster than playing the file through.
 * Video: MP4, H.264 (VP9 in WebM where H.264 can't be encoded), the long side at most 1280 px, at most
 * 30 frames a second, about 900 kb/s; its sound Opus at 64 kb/s. Audio alone: Opus at 48 kb/s.
 * A long file gets less, so the result fits the size limit (see `plan`): a smaller picture, fewer frames.
 * The original is kept when it is already small enough, or when the file can't be read.
 */

const MEDIA_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|webm|mp4|m4v|mov|mkv|avi|3gp)$/i

export const isMediaFile = (f: { name: string; type: string }) => /^(audio|video)\//.test(f.type) || MEDIA_EXT.test(f.name)

export const VIDEO = { longSide: 1280, frameRate: 30, bitrate: 900_000, audioBitrate: 64_000 }
export const AUDIO = { bitrate: 48_000 }

/** The size to scale a video to: the long side at most `max`, even numbers (encoders want them). */
export function fitSize(w: number, h: number, max = VIDEO.longSide) {
  const k = Math.min(1, max / Math.max(w, h))
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2)
  return { width: even(w), height: even(h) }
}

export type Plan = { videoBitrate: number; audioBitrate: number; longSide: number; frameRate: number }

/** Least video bit rate worth making: below it the picture is mush, and the file is too long to keep. */
const MIN_VIDEO = 100_000

/**
 * The bit rates for a file of `duration` seconds to come out under `maxBytes` (with room for the container),
 * at most the usual ones. Null when even the least would be too big: the file is too long.
 */
export function plan(duration: number, video: boolean, maxBytes: number): Plan | null {
  const budget = duration > 0 ? (maxBytes * 8 * 0.92) / duration : Infinity
  if (!video) {
    const audioBitrate = Math.min(AUDIO.bitrate, Math.floor(budget))
    return audioBitrate < 16_000 ? null : { videoBitrate: 0, audioBitrate, longSide: 0, frameRate: 0 }
  }
  const audioBitrate = budget >= 600_000 ? VIDEO.audioBitrate : budget >= 300_000 ? 48_000 : 32_000
  const videoBitrate = Math.floor(Math.min(VIDEO.bitrate, budget - audioBitrate))
  if (videoBitrate < MIN_VIDEO) return null
  // Fewer pixels and frames at a low bit rate: sharper for its size, and much quicker to encode.
  return { videoBitrate, audioBitrate, longSide: videoBitrate >= 600_000 ? VIDEO.longSide : videoBitrate >= 300_000 ? 854 : 640, frameRate: videoBitrate >= 400_000 ? VIDEO.frameRate : 24 }
}

/** How long a file of this size may be at most, in whole minutes, to fit `maxBytes`. */
export const longestMinutes = (video: boolean, maxBytes: number) => Math.floor((maxBytes * 8 * 0.92) / (video ? MIN_VIDEO + 32_000 : 16_000) / 60)

/**
 * Scales each frame down in the browser. Mediabunny's own resize takes about twice as long, and it was most of
 * the wait: a minute of 1080p took ~35 s that way, ~16 s this way. Each frame keeps its own shape, so a rotated
 * one still comes out the right way round.
 */
function shrink(longSide: number) {
  return async (sample: { toVideoFrame(): VideoFrame; timestamp: number; duration: number }) => {
    const frame = sample.toVideoFrame()
    try {
      const { width, height } = fitSize(frame.displayWidth, frame.displayHeight, longSide)
      const bitmap = await createImageBitmap(frame, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' })
      try { return new VideoFrame(bitmap, { timestamp: Math.round(sample.timestamp * 1e6), duration: Math.round(sample.duration * 1e6) }) } finally { bitmap.close() }
    } finally { frame.close() }
  }
}

export type Compressed = { file: File; compressed: boolean; problem?: string }

/**
 * Makes an audio or video file small. Never loses the picture: when the video can't be decoded on this device
 * (HEVC from an iPhone, on Linux) the original comes back with the reason, and the caller decides.
 */
export async function compressMedia(file: File, maxBytes: number, onProgress?: (share: number) => void, signal?: AbortSignal): Promise<Compressed> {
  const keep = (problem?: string): Compressed => ({ file, compressed: false, problem })
  let m: typeof import('mediabunny')
  try { m = await import('mediabunny') } catch { return keep('the compressor couldn’t load') }
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audioTrack = await input.getPrimaryAudioTrack()
    if (!video && !audioTrack) return keep('it has no sound or picture DevFlow can read')
    if (video && !(await video.canDecode())) return keep(`its video (${video.codec ?? 'unknown format'}) can’t be decoded in this browser`)
    const duration = await input.computeDuration().catch(() => 0)
    const p = plan(duration, !!video, maxBytes)
    if (!p) return keep(`it is ${Math.round(duration / 60)} minutes long; up to about ${longestMinutes(!!video, maxBytes)} minutes fit`)
    // Already as small as it would come out: kept as it is, with no wait.
    if (file.size <= maxBytes && duration > 0 && (file.size * 8) / duration <= (p.videoBitrate + p.audioBitrate) * 1.15) return keep()
    const size = video ? fitSize(video.displayWidth, video.displayHeight, p.longSide) : null
    const avc = video ? await m.canEncodeVideo('avc', { width: size!.width, height: size!.height, bitrate: p.videoBitrate }) : false
    const format = video && avc ? new m.Mp4OutputFormat({ fastStart: 'in-memory' }) : new m.WebMOutputFormat()
    const output = new m.Output({ format, target: new m.BufferTarget() })
    const conversion = await m.Conversion.init({
      input, output,
      video: video ? { codec: avc ? 'avc' : 'vp9', frameRate: p.frameRate, bitrate: p.videoBitrate, forceTranscode: true, ...(size!.width < video.displayWidth ? { process: shrink(p.longSide) } : {}) } : undefined,
      audio: { codec: 'opus', bitrate: p.audioBitrate, numberOfChannels: 2, forceTranscode: true },
    })
    // A dropped video track would leave a "video" of sound alone: keep the original then.
    if (!conversion.isValid || (video && conversion.discardedTracks.some(t => t.track.type === 'video'))) return keep('it can’t be re-encoded in this browser')
    if (onProgress) conversion.onProgress = onProgress
    const stop = () => { void conversion.cancel() }
    signal?.addEventListener('abort', stop)
    try { await conversion.execute() } finally { signal?.removeEventListener('abort', stop) }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const buffer = (output.target as InstanceType<typeof m.BufferTarget>).buffer
    if (!buffer || buffer.byteLength >= file.size) return keep()
    const ext = video && avc ? 'mp4' : 'webm'
    const mime = video ? (avc ? 'video/mp4' : 'video/webm') : 'audio/webm'
    return { file: new File([buffer], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: mime }), compressed: true }
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    return keep(`it couldn’t be read (${(e as Error)?.message ?? 'unknown error'})`)
  } finally {
    input.dispose?.()
  }
}
