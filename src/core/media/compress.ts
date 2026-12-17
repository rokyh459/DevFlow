/*
 * Audio and video are made small before they're attached: every attached file is backed up to GitHub.
 * Re-encoded on this device with WebCodecs (mediabunny), much faster than playing the file through.
 * Video: MP4, H.264 (VP9 in WebM where H.264 can't be encoded), the long side at most 1280 px, at most
 * 30 frames a second, about 900 kb/s; its sound Opus at 64 kb/s. Audio alone: Opus at 48 kb/s.
 * The original is kept when it is already smaller, or when the file can't be read.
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

export type Compressed = { file: File; compressed: boolean; problem?: string }

/**
 * Makes an audio or video file small. Never loses the picture: when the video can't be decoded on this device
 * (HEVC from an iPhone, on Linux) the original comes back with the reason, and the caller decides.
 */
export async function compressMedia(file: File, onProgress?: (share: number) => void, signal?: AbortSignal): Promise<Compressed> {
  const keep = (problem?: string): Compressed => ({ file, compressed: false, problem })
  let m: typeof import('mediabunny')
  try { m = await import('mediabunny') } catch { return keep('the compressor couldn’t load') }
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audioTrack = await input.getPrimaryAudioTrack()
    if (!video && !audioTrack) return keep('it has no sound or picture DevFlow can read')
    if (video && !(await video.canDecode())) return keep(`its video (${video.codec ?? 'unknown format'}) can’t be decoded in this browser`)
    const avc = video ? await m.canEncodeVideo('avc', { width: 1280, height: 720, bitrate: VIDEO.bitrate }) : false
    const format = video && avc ? new m.Mp4OutputFormat({ fastStart: 'in-memory' }) : new m.WebMOutputFormat()
    const output = new m.Output({ format, target: new m.BufferTarget() })
    const size = video ? fitSize(video.displayWidth, video.displayHeight) : null
    const conversion = await m.Conversion.init({
      input, output,
      video: video ? { codec: avc ? 'avc' : 'vp9', width: size!.width, height: size!.height, fit: 'contain', frameRate: VIDEO.frameRate, bitrate: VIDEO.bitrate, forceTranscode: true } : undefined,
      audio: { codec: 'opus', bitrate: video ? VIDEO.audioBitrate : AUDIO.bitrate, numberOfChannels: 2, forceTranscode: true },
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
