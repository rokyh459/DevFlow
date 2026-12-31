import React, { type ReactNode } from 'react'
import { cx, useStableId } from '../core'

/**
 * A value on a range. The filled part of the track shows the value; while dragging, a bubble shows the number.
 * Label both ends when the range is a trade-off ("Faster … Thorough").
 */
export function Slider({ value, onChange, min = 0, max = 100, step = 1, label, format = String, minLabel, maxLabel, disabled, id: givenId, ...aria }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string
  format?: (v: number) => string; minLabel?: ReactNode; maxLabel?: ReactNode; disabled?: boolean; id?: string
  'aria-describedby'?: string
}) {
  const id = useStableId(givenId)
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className={cx('slider', disabled && 'disabled')} style={{ '--pct': `${pct}%`, '--p': pct / 100 } as React.CSSProperties}>
      <div className="slider-track-wrap">
        <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label}
          aria-valuetext={format(value)} aria-describedby={aria['aria-describedby']} onChange={e => onChange(Number(e.target.value))} />
        <span className="slider-bubble" aria-hidden="true">{format(value)}</span>
      </div>
      {(minLabel || maxLabel) && <div className="slider-ends" aria-hidden="true"><span>{minLabel}</span><span>{maxLabel}</span></div>}
    </div>
  )
}
