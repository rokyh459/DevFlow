import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Play, Square, Trash2, Upload, Volume2 } from 'lucide-react'
import { newId } from '../../core/model/ids'
import { audioContext, decode, deleteCustomSound, extOf, MAX_CLIP, MAX_FILE, playClip, saveCustomSound, soundBlob, type CustomSound } from '../../core/notify/sounds'
import { Button, Field, FileField, Input, Slider, WindowForm, closeWindow, openWindow } from '../../ui'

/*
 * A sound of one's own: add an audio file, then pick the part that plays on the file's waveform (drag either edge, or
 * the part itself; arrows move an edge), hear it, set how loud. Kept in the backup with everything else.
 */

const BARS = 140
const STEP = 0.05
const secs = (s: number) => `${s.toFixed(2)} s`

/** The loudest point in each slice of the file, 0 to 1: the waveform. */
function peaksOf(buffer: AudioBuffer) {
  const data = buffer.getChannelData(0), size = Math.max(1, Math.floor(data.length / BARS)), out: number[] = []
  for (let i = 0; i < BARS; i++) {
    let max = 0
    for (let j = i * size, end = Math.min(data.length, j + size); j < end; j += 16) max = Math.max(max, Math.abs(data[j]))
    out.push(max)
  }
  const top = Math.max(...out, 0.0001)
  return out.map(v => Math.max(0.04, v / top))
}

/** Opens the editor in a window of its own; editing a sound that's already open brings that window back. */
export function openSoundEditor(sound: CustomSound | null, onSaved: (s: CustomSound) => void) {
  const id = `sound-${sound?.id ?? 'new'}`
  openWindow(close => <SoundEditor sound={sound} close={close} onSaved={s => { onSaved(s); closeWindow(id) }} />, { id, icon: <AudioLines size={16} /> })
}

function SoundEditor({ sound, close, onSaved }: { sound: CustomSound | null; close: () => void; onSaved: (s: CustomSound) => void }) {
  const [file, setFile] = useState<Blob | null>(null)
  /** A file picked here, to keep; the sound's own is already kept. */
  const [picked, setPicked] = useState<File | null>(null)
  useEffect(() => { if (sound) void soundBlob(sound).then(b => { if (b) setFile(f => f ?? b) }) }, [sound])
  const [name, setName] = useState(sound?.name ?? '')
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [start, setStart] = useState(sound?.start ?? 0)
  const [end, setEnd] = useState(sound?.end ?? 0)
  const [volume, setVolume] = useState(Math.round((sound?.volume ?? 0.8) * 100))
  const [playing, setPlaying] = useState<{ at: number; stop: () => void } | null>(null)
  const [head, setHead] = useState<number | null>(null)
  const wave = useRef<HTMLDivElement>(null)

  // A new file: decode it, and start with its first seconds.
  useEffect(() => {
    if (!file) return
    let live = true
    setError(null)
    decode(file).then(b => {
      if (!live) return
      setBuffer(b)
      if (picked) { setStart(0); setEnd(Math.min(b.duration, 3)) }
    }).catch(() => { if (live) { setBuffer(null); setError('This file can’t be played. Try an MP3, WAV, OGG or M4A file.') } })
    return () => { live = false }
  }, [file, picked])

  const peaks = useMemo(() => (buffer ? peaksOf(buffer) : []), [buffer])
  const duration = buffer?.duration ?? 0
  const pct = (s: number) => `${(s / (duration || 1)) * 100}%`

  // The line that follows the sound while it plays.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = async () => {
      const c = await audioContext(), t = start + (c.currentTime - playing.at)
      if (t >= end) { setPlaying(null); setHead(null); return }
      setHead(Math.max(start, t))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, start, end])
  useEffect(() => () => playing?.stop(), [playing])

  const play = async () => {
    if (playing) { playing.stop(); setPlaying(null); setHead(null); return }
    if (!buffer) return
    const c = await audioContext(), p = playClip(c, buffer, start, end, volume / 100)
    setPlaying({ at: p.startedAt, stop: p.stop })
  }

  const clamp = (s: number) => Math.min(duration, Math.max(0, s))
  const setEdges = (a: number, b: number) => {
    a = clamp(a); b = clamp(b)
    if (b - a > MAX_CLIP) b = a + MAX_CLIP
    if (b - a < 0.1) return
    setStart(a); setEnd(b)
  }
  const timeAt = (x: number) => { const r = wave.current!.getBoundingClientRect(); return clamp(((x - r.left) / r.width) * duration) }

  /** Dragging an edge, the part itself, or anywhere else on the waveform (which moves the part there). */
  const drag = (what: 'start' | 'end' | 'part') => (e: React.PointerEvent) => {
    if (!buffer) return
    e.preventDefault(); e.stopPropagation()
    const from = timeAt(e.clientX), a0 = start, b0 = end
    const move = (ev: PointerEvent) => {
      const t = timeAt(ev.clientX)
      if (what === 'start') setEdges(Math.min(t, b0 - 0.1), b0)
      else if (what === 'end') setEdges(a0, Math.max(t, a0 + 0.1))
      else { const d = Math.min(duration - b0, Math.max(-a0, t - from)); setEdges(a0 + d, b0 + d) }
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const jump = (e: React.PointerEvent) => {
    if (!buffer) return
    const t = timeAt(e.clientX), len = end - start
    const a = Math.min(Math.max(0, t - len / 2), duration - len)
    setEdges(a, a + len)
    drag('part')(e)
  }
  const keys = (edge: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    const by = d * (e.shiftKey ? STEP * 10 : STEP)
    if (edge === 'start') setEdges(Math.min(start + by, end - 0.1), end)
    else setEdges(start, Math.max(end + by, start + 0.1))
  }

  const pick = (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (f.size > MAX_FILE) { setError('That file is over 10 MB. A short clip is enough.'); return }
    setFile(f)
    setPicked(f)
    if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 40))
  }

  const save = async () => {
    if (!file || !buffer) return
    const s: CustomSound = {
      id: sound?.id ?? newId(), name: name.trim() || 'My sound', mime: picked?.type || sound?.mime || 'audio/mpeg', ext: picked ? extOf(picked) : sound?.ext ?? 'mp3',
      start, end, volume: volume / 100, duration, updatedAt: new Date().toISOString(),
    }
    await saveCustomSound(s, picked ?? undefined)
    onSaved(s)
  }
  const remove = async () => { if (sound) { await deleteCustomSound(sound.id); close() } }

  return (
    <WindowForm size="l" title={sound ? `Edit “${sound.name}”` : 'Your own sound'} name={name.trim() || undefined}
      description="Add an audio file, then pick the part that plays. It goes into your backup, so every computer has it."
      onSubmit={e => { e.preventDefault(); void save() }}
      footer={<>
        {sound && <Button variant="danger" icon={<Trash2 size={14} />} onClick={remove} className="snd-delete">Delete</Button>}
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!buffer}>Use this sound</Button>
      </>}>
      {(!file && !sound) || (!buffer && error) ? (
        <div className="snd-pick">
          <FileField files={[]} accept="audio/*" onChange={pick} hint="or drop one here: MP3, WAV, OGG or M4A, up to 10 MB" />
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
      ) : (
        <div className="snd-edit">
          <Field label="Name"><Input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="My sound" /></Field>
          <div className="snd-stage">
            <div className="snd-wave" ref={wave} onPointerDown={jump} data-loading={!buffer || undefined}>
              <div className="snd-bars" aria-hidden="true">
                {peaks.map((p, i) => {
                  const t = ((i + 0.5) / BARS) * duration
                  return <span key={i} style={{ height: `${p * 100}%` }} data-in={(t >= start && t <= end) || undefined} />
                })}
              </div>
              {buffer && <>
                <div className="snd-shade" style={{ left: 0, width: pct(start) }} />
                <div className="snd-shade" style={{ left: pct(end), right: 0 }} />
                <div className="snd-part" style={{ left: pct(start), width: pct(end - start) }} onPointerDown={drag('part')} />
                <div className="snd-edge" role="slider" tabIndex={0} aria-label="Where it starts" aria-valuemin={0} aria-valuemax={Number(duration.toFixed(2))}
                  aria-valuenow={Number(start.toFixed(2))} aria-valuetext={secs(start)} style={{ left: pct(start) }} onPointerDown={drag('start')} onKeyDown={keys('start')} />
                <div className="snd-edge" role="slider" tabIndex={0} aria-label="Where it ends" aria-valuemin={0} aria-valuemax={Number(duration.toFixed(2))}
                  aria-valuenow={Number(end.toFixed(2))} aria-valuetext={secs(end)} style={{ left: pct(end) }} onPointerDown={drag('end')} onKeyDown={keys('end')} />
                {head !== null && <div className="snd-head" style={{ left: pct(head) }} />}
              </>}
            </div>
            <div className="snd-ruler" aria-hidden="true">
              {buffer && <>
                <span className="snd-mark" style={{ left: pct(start) }} data-in={start / (duration || 1) < 0.12 || undefined}>{secs(start)}</span>
                <span className="snd-mark" style={{ left: pct(end) }} data-in={end / (duration || 1) > 0.88 || undefined}>{secs(end)}</span>
              </>}
            </div>
          </div>
          <div className="snd-player">
            <button type="button" className="snd-play" aria-label={playing ? 'Stop' : 'Play this part'} disabled={!buffer} onClick={play}>
              {playing ? <Square size={14} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            </button>
            <div className="snd-len">
              <strong>{secs(end - start)}</strong>
              <span>{end - start >= MAX_CLIP - 0.01 ? `The longest it can be, of ${secs(duration)}` : `From ${secs(start)} to ${secs(end)}, of ${secs(duration)}`}</span>
            </div>
            <div className="snd-volume">
              <Volume2 size={15} aria-hidden="true" />
              <Slider label="Volume" value={volume} min={5} max={100} step={5} format={v => `${v}%`} onChange={setVolume} />
              <span className="snd-vol-value">{volume}%</span>
            </div>
            <label className="btn small ghost snd-replace"><Upload size={13} aria-hidden="true" />Another file
              <input type="file" accept="audio/*" hidden onChange={e => { pick([...(e.target.files ?? [])]); e.target.value = '' }} />
            </label>
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
          <p className="snd-tip">Drag an edge or the lit part, or click the waveform to move it there. Arrow keys nudge a focused edge; Shift for bigger steps.</p>
        </div>
      )}
    </WindowForm>
  )
}
