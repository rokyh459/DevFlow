import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Download, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, Volume1, Volume2, VolumeX } from 'lucide-react'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { IconButton, Menu, cx } from '@devflow/ui'

/*
 * DevFlow's own audio and video player. Video: the picture with a control bar that hides while it plays.
 * Audio: a card with the sound's waveform, which is also the seek bar. Keys: Space or K play and pause,
 * ← → move 5 s, ↑ ↓ volume, M mute, F full screen.
 */

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]

export function clock(s: number) {
  if (!Number.isFinite(s) || s < 0) s = 0
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`
}

/** The frame takes the shape of what it shows (features/media.css): its width over its height, and its own width in pixels. */
const shape = (w: number, h: number) => (w && h ? { '--ar': w / h, '--own-w': `${w}px` } as React.CSSProperties : undefined)

/** A media element's state, kept in React. */
function useMedia(el: React.RefObject<HTMLMediaElement | null>) {
  const [s, set] = useState({ playing: false, time: 0, duration: 0, buffered: 0, volume: 1, muted: false, rate: 1, ended: false, waiting: false })
  useEffect(() => {
    const m = el.current
    if (!m) return
    const sync = () => {
      // A WebM recorded in the browser reports Infinity until it has been read to the end once.
      const duration = Number.isFinite(m.duration) ? m.duration : 0
      const buffered = m.buffered.length ? m.buffered.end(m.buffered.length - 1) : 0
      set({ playing: !m.paused, time: m.currentTime, duration, buffered, volume: m.volume, muted: m.muted, rate: m.playbackRate, ended: m.ended, waiting: false })
    }
    const wait = () => set(v => ({ ...v, waiting: true }))
    const events = ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'progress', 'volumechange', 'ratechange', 'ended', 'seeked', 'playing']
    events.forEach(e => m.addEventListener(e, sync))
    m.addEventListener('waiting', wait)
    // Smooth progress while playing: timeupdate only fires about four times a second.
    let raf = 0
    const tick = () => { if (!m.paused) set(v => ({ ...v, time: m.currentTime })); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => { events.forEach(e => m.removeEventListener(e, sync)); m.removeEventListener('waiting', wait); cancelAnimationFrame(raf) }
  }, [])
  return s
}

/** A horizontal slider built from divs: pointer drag, click, and arrow keys. */
function Track({ value, max, buffered, onSeek, label, valueText, className, children }: {
  value: number; max: number; buffered?: number; onSeek: (v: number) => void; label: string; valueText: string; className?: string; children?: React.ReactNode
}) {
  const el = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const at = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * max
  }
  const shown = drag ?? value
  const pct = max ? (shown / max) * 100 : 0
  return (
    <div
      ref={el} className={cx('mp-track', className)} role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(shown * 100) / 100} aria-valuetext={valueText}
      style={{ '--p': `${pct}%`, '--b': `${max && buffered ? Math.min(100, (buffered / max) * 100) : 0}%` } as React.CSSProperties}
      data-drag={drag !== null || undefined}
      onPointerDown={e => { if (!max) return; e.currentTarget.setPointerCapture(e.pointerId); const v = at(e); setDrag(v); onSeek(v) }}
      onPointerMove={e => { if (drag !== null) { const v = at(e); setDrag(v); onSeek(v) } }}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={e => {
        const step = max / 20
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); onSeek(Math.min(max, value + step)) }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onSeek(Math.max(0, value - step)) }
        else if (e.key === 'Home') { e.preventDefault(); onSeek(0) }
        else if (e.key === 'End') { e.preventDefault(); onSeek(max) }
      }}
    >
      {children ?? <><span className="mp-rail" /><span className="mp-buffered" /><span className="mp-fill" /><span className="mp-knob" /></>}
    </div>
  )
}

function Volume({ media, s }: { media: React.RefObject<HTMLMediaElement | null>; s: ReturnType<typeof useMedia> }) {
  const level = s.muted ? 0 : s.volume
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2
  return (
    <div className="mp-volume">
      <IconButton small label={s.muted ? 'Unmute' : 'Mute'} onClick={() => { const m = media.current!; m.muted = !m.muted }}><Icon size={16} /></IconButton>
      <Track className="mp-vol-track" label="Volume" value={level} max={1} valueText={`${Math.round(level * 100)}%`}
        onSeek={v => { const m = media.current!; m.volume = v; m.muted = v === 0 }} />
    </div>
  )
}

function Speed({ media, rate }: { media: React.RefObject<HTMLMediaElement | null>; rate: number }) {
  return (
    <Menu<number> label="Speed" placement="top-end" onPick={r => { media.current!.playbackRate = r }}
      items={SPEEDS.map(r => ({ value: r, label: r === 1 ? 'Normal' : `${r}×`, checked: rate === r }))}
      trigger={p => <button type="button" className="mp-speed" aria-label={`Speed ${rate}×`} {...p}>{rate}×</button>} />
  )
}

/** Keys shared by both players. */
function keys(e: React.KeyboardEvent, m: HTMLMediaElement | null, full?: () => void) {
  if (!m || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('[role="menu"], input')) return
  const k = e.key.toLowerCase()
  const done = () => e.preventDefault()
  if (k === ' ' || k === 'k') { if ((e.target as HTMLElement).closest('button') && k === ' ') return; done(); void (m.paused ? m.play() : m.pause()) }
  else if (k === 'arrowright') { done(); m.currentTime = Math.min(m.duration || 0, m.currentTime + 5) }
  else if (k === 'arrowleft') { done(); m.currentTime = Math.max(0, m.currentTime - 5) }
  else if (k === 'arrowup') { done(); m.volume = Math.min(1, m.volume + 0.1); m.muted = false }
  else if (k === 'arrowdown') { done(); m.volume = Math.max(0, m.volume - 0.1) }
  else if (k === 'm') { done(); m.muted = !m.muted }
  else if (k === 'f' && full) { done(); full() }
}

export function VideoPlayer({ src, title, onDownload }: { src: string; title: string; onDownload: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const s = useMedia(video)
  const [full, setFull] = useState(false)
  const [idle, setIdle] = useState(false)
  const [size, setSize] = useState<React.CSSProperties>()
  const timer = useRef(0)
  const wake = () => { setIdle(false); clearTimeout(timer.current); timer.current = window.setTimeout(() => setIdle(true), 2200) }
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', on)
    return () => { document.removeEventListener('fullscreenchange', on); clearTimeout(timer.current) }
  }, [])
  const toggle = () => { const v = video.current!; void (v.paused ? v.play() : v.pause()) }
  const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen() }
  const pip = () => { if (document.pictureInPictureElement) void document.exitPictureInPicture(); else void video.current?.requestPictureInPicture() }
  const hidden = s.playing && idle
  return (
    <div ref={box} className={cx('mp-video', hidden && 'idle', full && 'full')} style={size} tabIndex={0} aria-label={title}
      onPointerMove={wake} onPointerLeave={() => s.playing && setIdle(true)} onKeyDown={e => { wake(); keys(e, video.current, fullscreen) }}>
      <video ref={video} src={src} playsInline preload="metadata" onLoadedMetadata={e => setSize(shape(e.currentTarget.videoWidth, e.currentTarget.videoHeight))} onClick={toggle} onDoubleClick={fullscreen} />
      {!s.playing && (
        <button type="button" className="mp-big" aria-label={s.ended ? 'Play again' : 'Play'} onClick={() => { toggle(); box.current?.focus({ preventScroll: true }) /* this button goes: the keys stay with the player */ }}>
          {s.ended ? <RotateCcw size={26} /> : <Play size={28} fill="currentColor" />}
        </button>
      )}
      {s.waiting && s.playing && <span className="mp-spinner" aria-hidden="true" />}
      <div className="mp-bar" onPointerDown={e => e.stopPropagation()}>
        <Track label="Seek" value={s.time} max={s.duration} buffered={s.buffered} valueText={`${clock(s.time)} of ${clock(s.duration)}`}
          onSeek={v => { video.current!.currentTime = v }} />
        <div className="mp-row">
          <IconButton small label={s.playing ? 'Pause' : 'Play'} onClick={toggle}>{s.playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</IconButton>
          <Volume media={video} s={s} />
          <span className="mp-time">{clock(s.time)} <span>/ {clock(s.duration)}</span></span>
          <span className="spacer" />
          <Speed media={video} rate={s.rate} />
          {'pictureInPictureEnabled' in document && document.pictureInPictureEnabled && <IconButton small label="Picture in picture" onClick={pip}><PictureInPicture2 size={16} /></IconButton>}
          <IconButton small label="Download" onClick={onDownload}><Download size={16} /></IconButton>
          <IconButton small label={full ? 'Exit full screen' : 'Full screen'} onClick={fullscreen}>{full ? <Minimize size={16} /> : <Maximize size={16} />}</IconButton>
        </div>
      </div>
    </div>
  )
}

/** Bars read from the sound: more than the widest screen shows, so another width only groups them again. */
const FINEST = 600
/** One bar and the gap after it, in pixels. */
const BAR = 6

/** Peaks of the sound, from 0 to 1, as many as fit in `width`: read once, on this device. */
function useWaveform(data: string, width: number) {
  const [fine, setPeaks] = useState<number[] | null>(null)
  const bars = Math.min(FINEST, Math.max(24, Math.floor(width / BAR)))
  const peaks = useMemo(() => fine?.length ? Array.from({ length: bars }, (_, i) => Math.max(...fine.slice(Math.floor(i * FINEST / bars), Math.floor((i + 1) * FINEST / bars)))) : fine, [fine, bars])
  useEffect(() => {
    let live = true
    const ctx = new OfflineAudioContext(1, 1, 44100)
    ctx.decodeAudioData(base64ToBytes(data).buffer.slice(0) as ArrayBuffer).then(buf => {
      const ch = buf.getChannelData(0)
      const size = Math.max(1, Math.floor(ch.length / FINEST))
      const out: number[] = []
      for (let i = 0; i < FINEST; i++) {
        let max = 0
        for (let j = i * size, end = Math.min(ch.length, j + size); j < end; j += 4) { const v = Math.abs(ch[j]); if (v > max) max = v }
        out.push(max)
      }
      const top = Math.max(0.01, ...out)
      if (live) setPeaks(out.map(v => Math.max(0.06, Math.pow(v / top, 0.8))))
    }, () => { if (live) setPeaks([]) })
    return () => { live = false }
  }, [data])
  return peaks
}

export function AudioPlayer({ src, data, title, onDownload }: { src: string; data: string; title: string; onDownload: () => void }) {
  const audio = useRef<HTMLAudioElement>(null)
  const s = useMedia(audio)
  const main = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const seen = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    seen.observe(main.current!)
    return () => seen.disconnect()
  }, [])
  const peaks = useWaveform(data, width)
  const toggle = () => { const a = audio.current!; void (a.paused ? a.play() : a.pause()) }
  const skip = (d: number) => { const a = audio.current!; a.currentTime = Math.min(Math.max(0, a.currentTime + d), a.duration || 0) }
  const pct = s.duration ? s.time / s.duration : 0
  return (
    <div className="mp-audio" tabIndex={0} aria-label={title} onKeyDown={e => keys(e, audio.current)}>
      <audio ref={audio} src={src} preload="metadata" />
      <button type="button" className="mp-play" aria-label={s.playing ? 'Pause' : 'Play'} onClick={toggle}>
        {s.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <div ref={main} className="mp-audio-main">
        <div className="mp-audio-head">
          <strong>{title}</strong>
          <span className="mp-time">{clock(s.time)} <span>/ {clock(s.duration)}</span></span>
        </div>
        <Track className="mp-wave" label="Seek" value={s.time} max={s.duration} valueText={`${clock(s.time)} of ${clock(s.duration)}`}
          onSeek={v => { audio.current!.currentTime = v }}>
          {peaks?.length
            ? peaks.map((p, i) => <span key={i} className={cx('mp-bar-w', (i + 0.5) / peaks.length <= pct && 'on')} style={{ height: `${p * 100}%` }} />)
            : <><span className="mp-rail" /><span className="mp-fill" /><span className="mp-knob" /></>}
        </Track>
        <div className="mp-row">
          <IconButton small label="Back 10 seconds" onClick={() => skip(-10)}><RotateCcw size={15} /></IconButton>
          <IconButton small label="Forward 10 seconds" onClick={() => skip(10)}><RotateCw size={15} /></IconButton>
          <Volume media={audio} s={s} />
          <span className="spacer" />
          <Speed media={audio} rate={s.rate} />
          <IconButton small label="Download" onClick={onDownload}><Download size={16} /></IconButton>
        </div>
      </div>
    </div>
  )
}

/** A picture, centred on a stage that fills the page's height, with a full-screen button. F or a double click toggles it. */
export function ImageViewer({ src, title, drawing, onDownload }: { src: string; title: string; /** Dark lines on nothing: turned round in the dark theme. */ drawing?: boolean; onDownload?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [size, setSize] = useState<React.CSSProperties>()
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen() }
  return (
    <div ref={box} className={cx('img-stage', full && 'full')} style={size} tabIndex={0} aria-label={title}
      onKeyDown={e => { if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); fullscreen() } }}>
      <img src={src} alt={title} className={drawing ? 'drawing' : undefined} onLoad={e => setSize(shape(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))} onDoubleClick={fullscreen} />
      <div className="img-tools">
        {onDownload && <IconButton small label="Download" onClick={onDownload}><Download size={16} /></IconButton>}
        <IconButton small label={full ? 'Exit full screen' : 'Full screen'} onClick={fullscreen}>{full ? <Minimize size={16} /> : <Maximize size={16} />}</IconButton>
      </div>
    </div>
  )
}
