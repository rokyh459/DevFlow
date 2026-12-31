import React, { createContext, useContext, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../core'
import { ScrollArea } from '../ScrollArea'
import { closeWindow, restoreWindow, set, findWindow, EDGE, keepIn, closers } from './store'

/* ───────────────────────── What goes in a window ───────────────────────── */

export const Here = createContext<{ id: string; slot: HTMLElement | null } | null>(null)
/** For what's inside a window. */
export function useWindow() {
  const id = useContext(Here)?.id ?? ''
  return { close: () => closeWindow(id), show: () => restoreWindow(id) }
}

/** Tells the frame what this is called. Before the first paint, so nothing is seen without a title. */
function useMeta(id: string, title: string, name: string, width?: number, height?: number) {
  useLayoutEffect(() => { set(id, { title, name }) }, [id, title, name])
  useLayoutEffect(() => {
    const w = findWindow(id)
    if (!width || !w) return  // closed before what is in it was here
    const wide = Math.min(width, innerWidth - 2 * EDGE)
    set(id, { width: wide, ...(height ? { height: Math.min(height, innerHeight - 2 * EDGE), y: Math.max(EDGE, Math.round((innerHeight - height) / 2)) } : {}), x: keepIn(w.x - (wide - w.width) / 2, w.y, wide).x })
  }, [id])
}

/** A form in a window: a card that scrolls, with the buttons on the frame under it. ⌘↵ submits. Takes what Modal takes. */
export function WindowForm({ title, name, description, children, footer, size = 'm', fill, question, onSubmit, onClose }: {
  title: string
  /** What tells it apart in the dock, like the title being typed. Default: `title`. */
  name?: string
  description?: ReactNode
  children?: ReactNode
  /** Buttons at the bottom, secondary first, primary last. */
  footer?: ReactNode
  size?: 'm' | 'l' | 'xl'
  /** One of its parts takes the height that is left, and scrolls by itself (`flex: 1 1 …; min-height`). */
  fill?: boolean
  /** Only a yes or no: a small window that shows its whole title. Mark the safe button data-autofocus. */
  question?: boolean
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void
  /** Only when closing does something itself. Otherwise the window closes, and asks first if something was typed. */
  onClose?: () => void
}) {
  const { id } = useContext(Here)!
  useMeta(id, title, name?.trim() || title, question ? 416 : { m: 480, l: 640, xl: 880 }[size])
  useEffect(() => { if (onClose) closers.set(id, onClose) })
  useEffect(() => () => { closers.delete(id) }, [id])
  const Body = onSubmit ? 'form' : 'div'
  return (
    <Body className="win-form" data-question={question || undefined} noValidate={onSubmit ? true : undefined}
      onSubmit={onSubmit && ((e: React.FormEvent<HTMLElement>) => {
        const form = e.currentTarget
        onSubmit(e as React.FormEvent<HTMLFormElement>)
        // What has to be fixed, once it's marked.
        requestAnimationFrame(() => requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()))
      })}
      onInput={(e: React.FormEvent<HTMLElement>) => { if (e.currentTarget.contains(e.target as Node) && !findWindow(id)?.touched) set(id, { touched: true }) }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (onSubmit && !e.defaultPrevented && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.currentTarget.contains(e.target as Node)) { e.preventDefault(); (e.currentTarget as HTMLFormElement).requestSubmit() }
      }}>
      <ScrollArea className="win-card" innerClassName={cx('win-body', fill && 'fill')} focusable={false}>
        {description && <p className="win-about">{description}</p>}
        {children}
      </ScrollArea>
      {footer && <footer className="win-foot">{footer}</footer>}
    </Body>
  )
}

/** Details in a window: `header` goes in the title bar, the contents scroll. They adapt with `@container sheet (min-width: …)`. */
export function WindowPanel({ label, name, header, tools, footer, children, className, bare, width, height }: {
  label: string
  /** What tells it apart in the dock. Default: `label`. */
  name?: string
  /** Replaces the title. */
  header?: ReactNode
  /** Beside the title, which stays. */
  tools?: ReactNode
  /** The window's own buttons, as a form has them. */
  footer?: ReactNode
  children: ReactNode
  className?: string
  /** The contents scroll by themselves. */
  bare?: boolean
  width?: number
  height?: number
}) {
  const here = useContext(Here)!
  useMeta(here.id, label, name?.trim() || label, width, height)
  return <>
    {(header || tools) && here.slot && createPortal(header ?? <span className="win-beside">{tools}</span>, here.slot)}
    <div className={cx('win-card win-panel', className)}>
      {bare ? children : <ScrollArea className="sheet-scroll" innerClassName="sheet-body" focusable={false}>{children}</ScrollArea>}
    </div>
    {footer && <footer className="win-foot">{footer}</footer>}
  </>
}
