import React, { cloneElement, isValidElement, type ReactNode } from 'react'
import { AlertCircle, Info } from 'lucide-react'
import { cx, useStableId } from '../core'
import { Tooltip } from '../Tooltip'

/** What a control is given to belong to its label. */
type Wired = Pick<React.InputHTMLAttributes<HTMLElement>, 'id' | 'required' | 'aria-describedby' | 'aria-invalid'>

/**
 * Labels a control and wires it up: the label points at the control (`id`), the hint and the error describe
 * it (aria-describedby), an error marks it invalid (aria-invalid) and is announced politely.
 * Works with every control here and with plain <input>/<textarea>.
 */
export function Field({ label, hint, info, error, required, optional, children, className, id: givenId, hideLabel, aside }: {
  label: ReactNode
  hint?: ReactNode
  /** Extra help that isn't needed every time: an icon beside the label shows it in a tooltip. */
  info?: ReactNode
  error?: ReactNode
  required?: boolean
  /** Mark the field "Optional" instead of marking required ones (when most fields are required). */
  optional?: boolean
  children: ReactNode
  className?: string
  id?: string
  /** Keep the label for screen readers only (a search box with an icon). */
  hideLabel?: boolean
  /** Something at the label's end: a counter, a link ("Forgot?"). */
  aside?: ReactNode
}) {
  const id = useStableId(givenId)
  const hintId = `${id}-hint`
  const infoId = `${id}-info`
  const errorId = `${id}-error`
  const describedBy = cx(hint ? hintId : null, info ? infoId : null, error ? errorId : null) || undefined
  const control = isValidElement<Wired>(children)
    ? cloneElement(children, {
      id: children.props.id ?? id,
      'aria-describedby': cx(children.props['aria-describedby'], describedBy) || undefined,
      'aria-invalid': error ? true : children.props['aria-invalid'],
      required: children.props.required ?? required,
    })
    : children
  return (
    <div className={cx('field', error && 'has-error', className)}>
      <div className={cx('field-label-row', hideLabel && 'visually-hidden')}>
        <span className="field-label-start">
          <label htmlFor={id} className="field-label">
            {label}
            {required && !optional && <span className="field-req" aria-hidden="true">*</span>}
            {optional && <span className="field-opt">Optional</span>}
          </label>
          {info && <>
            <Tooltip content={info} labelOnly openOnPress delay={150}>
              <button type="button" className="field-info" aria-label="More info" aria-describedby={infoId}><Info size={13} aria-hidden="true" /></button>
            </Tooltip>
            <span id={infoId} className="visually-hidden">{info}</span>
          </>}
        </span>
        {aside && <span className="field-aside">{aside}</span>}
      </div>
      {control}
      <div className="field-msgs" aria-live="polite">
        {error
          ? <p id={errorId} className="field-error"><AlertCircle size={13} aria-hidden="true" />{error}</p>
          : hint ? <p id={hintId} className="field-hint">{hint}</p> : null}
      </div>
    </div>
  )
}
