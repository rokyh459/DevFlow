import React, { useRef, useState } from 'react'
import { Pipette } from 'lucide-react'
import { Input } from './fields'
import './calendar.css'

/** Only Chrome has it, so TypeScript doesn't. */
type EyeDropper = new () => { open(): Promise<{ sRGBHex: string }> }

type Hsv = { h: number; s: number; v: number }
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i
const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))
/** "#abc", "abc" or "aabbcc" as "#aabbcc"; null when it isn't a colour. */
export const readHex = (s: string) => { const m = HEX.exec(s.trim())?.[1].toLowerCase(); return !m ? null : `#${m.length === 3 ? [...m].map(c => c + c).join('') : m}` }
export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b)
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: v ? d / v : 0, v }
}
export function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0') }
  return `#${f(5)}${f(3)}${f(1)}`
}

/** Any colour: a field for shade, a slider for hue, a hex code, and the screen picker. Reports once a choice settles, not while dragging. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  // Kept here as hue/shade: grey and black have no hue of their own, and the slider mustn't jump when passing them.
  const [hsv, setHsv] = useState(() => hexToHsv(readHex(value) ?? '#4f6ef7'))
  const [typed, setTyped] = useState<string | null>(null)
  const live = useRef(hsv)
  const hex = hsvToHex(hsv)
  const set = (next: Partial<Hsv>) => { live.current = { ...live.current, ...next }; setHsv(live.current); setTyped(null) }
  const settle = () => { const now = hsvToHex(live.current); if (now !== readHex(value)) onChange(now) }
  const point = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    set({ s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) })
  }
  const use = (text: string) => { const ok = readHex(text); if (ok) { set(hexToHsv(ok)); settle() } return ok }
  const Dropper = (window as Window & { EyeDropper?: EyeDropper }).EyeDropper

  return (
    <div className="color-pick" style={{ '--h': hsv.h, '--c': hex } as React.CSSProperties}>
      <div className="color-area" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); point(e) }}
        onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }} onPointerUp={settle} onPointerCancel={settle}>
        <div className="color-thumb" role="slider" tabIndex={0} aria-label="Shade" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)}
          aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
          onKeyDown={e => {
            const by = e.shiftKey ? 0.1 : 0.01
            const to = { ArrowLeft: { s: clamp(hsv.s - by) }, ArrowRight: { s: clamp(hsv.s + by) }, ArrowUp: { v: clamp(hsv.v + by) }, ArrowDown: { v: clamp(hsv.v - by) } }[e.key]
            if (to) { e.preventDefault(); set(to) }
          }} onKeyUp={settle} />
      </div>
      <input type="range" className="color-hue" aria-label="Hue" min={0} max={359} value={Math.round(hsv.h)} onChange={e => set({ h: Number(e.target.value) })} onPointerUp={settle} onKeyUp={settle} />
      <div className="color-row">
        <span className="color-now" aria-hidden="true" />
        <Input size="s" aria-label="Hex code" spellCheck={false} maxLength={7} value={typed ?? hex} invalid={typed !== null && !readHex(typed)}
          onChange={e => { const t = e.target.value; if (/^#?[0-9a-f]{6}$/i.test(t)) use(t); else setTyped(t) }}
          onBlur={() => { if (typed !== null) { use(typed); setTyped(null) } }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (typed !== null) use(typed) } }} />
        {Dropper && <button type="button" className="color-drop" aria-label="Pick a colour from the screen" title="Pick from the screen"
          onClick={() => new Dropper().open().then(r => use(r.sRGBHex), () => { /* cancelled */ })}><Pipette size={14} /></button>}
      </div>
    </div>
  )
}
