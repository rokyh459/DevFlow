import React from 'react'
import { Check, Plus } from 'lucide-react'
import { useStableId } from '../core'
import { ColorPicker } from '../ColorPicker'
import { Popover } from '../Popover'

/** A colour from a few swatches (radios), or any colour with the picker. */
export function ColorField({ value, onChange, swatches = [], id: givenId, label = 'Colour', compact }: {
  value: string; onChange: (v: string) => void; swatches?: string[]; id?: string; label?: string
  /** One control showing the colour; the swatches and the picker open from it. For tight rows. */
  compact?: boolean
}) {
  if (compact) return (
    <Popover label={label} placement="bottom-start" whole className="color-pop" trigger={t => (
      <button {...t} type="button" id={givenId} className="dropdown-trigger small color-trigger" aria-label={`${label}: ${value}`}>
        <span className="color-dot" style={{ background: value }} /><span className="dropdown-value mono">{value.toUpperCase()}</span>
      </button>
    )}>
      <div className="color-pick">
        <div className="color-field" role="radiogroup" aria-label={label}>
          {swatches.map(s => (
            <button key={s} type="button" role="radio" aria-checked={value.toLowerCase() === s.toLowerCase()} aria-label={s}
              className="swatch" style={{ '--swatch': s } as React.CSSProperties} onClick={() => onChange(s)}>
              {value.toLowerCase() === s.toLowerCase() && <Check size={12} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <ColorPicker key={value} value={value} onChange={onChange} />
      </div>
    </Popover>
  )
  const id = useStableId(givenId)
  const own = !swatches.some(s => s.toLowerCase() === value.toLowerCase())
  return (
    <div className="color-field" role="radiogroup" aria-label={label}>
      {swatches.map(s => (
        <button key={s} type="button" role="radio" aria-checked={value.toLowerCase() === s.toLowerCase()} aria-label={s}
          className="swatch" style={{ '--swatch': s } as React.CSSProperties} onClick={() => onChange(s)}>
          {value.toLowerCase() === s.toLowerCase() && <Check size={12} strokeWidth={3} />}
        </button>
      ))}
      <Popover label={`Custom ${label.toLowerCase()}`} placement="bottom-end" whole className="color-pop" trigger={t => (
        <button {...t} type="button" id={id} className="swatch custom" data-chosen={own || undefined} style={{ '--swatch': value } as React.CSSProperties}
          aria-label={`Custom ${label.toLowerCase()}${own ? `, ${value}` : ''}`} title="Another colour">{own ? <Check size={12} strokeWidth={3} /> : <Plus size={12} strokeWidth={3} />}</button>
      )}><ColorPicker value={value} onChange={onChange} /></Popover>
    </div>
  )
}
