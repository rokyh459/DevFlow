import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { PortalProvider, cx, reducedMotion, tabbables, useStableId } from './core'
import { Button, IconButton } from './Button'
import { ScrollArea } from './ScrollArea'

let openCount = 0

const Presence = createContext<{ open: boolean; onExited: () => void } | null>(null)

/**
 * For a dialog that only exists while it's needed: `<ModalPresence>{editing && <EditDialog />}</ModalPresence>`.
 * Without this, React removes the dialog the moment the condition turns false and it vanishes instead of
 * animating out. This keeps the last one rendered until its Modal has finished leaving. Every opening starts
 * with fresh state.
 */
export function ModalPresence({ children }: { children: ReactNode }) {
  const open = !!children
  const [kept, setKept] = useState<{ node: ReactNode; opening: number; open: boolean }>({ node: children, opening: 0, open })
  if (open ? kept.node !== children || !kept.open : kept.open) {
    setKept({ node: open ? children : kept.node, opening: open && !kept.open ? kept.opening + 1 : kept.opening, open })
  }
  const value = useMemo(() => ({ open, onExited: () => setKept(k => (k.open ? k : { ...k, node: null })) }), [open])
  return kept.node ? <Presence.Provider key={kept.opening} value={value}>{kept.node}</Presence.Provider> : null
}

export interface ModalProps {
  open: boolean
  /** Called when the user asks to close: Escape, the × button, a click on the backdrop. */
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Buttons at the bottom, secondary first, primary last. */
  footer?: ReactNode
  /** xl: a large window for reading, as tall as it is allowed to be. */
  size?: 's' | 'm' | 'l' | 'xl'
  /** false: Escape and the backdrop don't close it (unsaved work); the × still does unless hideClose. */
  dismissible?: boolean
  hideClose?: boolean
  /** Element to focus when it opens. Default: [autofocus] / [data-autofocus], then the first field, then the dialog. */
  initialFocus?: React.RefObject<HTMLElement | null>
  /** Wrap the body and footer in a <form> with this submit handler (Enter submits). */
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void
  className?: string
  /** Use when the visible title isn't a good accessible name. */
  label?: string
  /** Render children straight into the panel: they bring their own heading and buttons. */
  bare?: boolean
}

/**
 * A modal dialog built on the native <dialog> (showModal), which makes the rest of the page inert and puts
 * the dialog in the top layer. On top of that:
 * - focus moves in on open (see initialFocus) and goes back to what had it on close;
 * - Tab and Shift+Tab cycle inside the dialog (it never escapes to the browser's toolbar);
 * - Escape and a press on the backdrop close it, unless `dismissible` is false;
 * - the page behind doesn't scroll; nested modals stack;
 * - it's labelled by its title and described by its description;
 * - it scales in and fades out (reduced motion: a plain fade). Rendered conditionally, it needs ModalPresence
 *   around it for the way out.
 */
export function Modal({ open: wanted, onClose, title, description, children, footer, size = 'm', dismissible = true, hideClose,
  initialFocus, onSubmit, className, label, bare }: ModalProps) {
  const presence = useContext(Presence)
  const open = wanted && presence?.open !== false
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useStableId()
  const descId = useStableId()
  // Never on the first render, even when already open: the contents need the <dialog> to put their menus in.
  const [mounted, setMounted] = useState(false)
  const returnTo = useRef<HTMLElement | null>(null)
  const pressedBackdrop = useRef(false)

  // Open: remember focus, show modally, lock scroll. Close: animate out, then close and restore.
  useLayoutEffect(() => {
    const el = ref.current
    if (open) {
      setMounted(true)
      return
    }
    const leaving = wanted  // closed by ModalPresence, which is waiting to unmount it
    if (!el?.open) { if (leaving) presence?.onExited(); return }
    el.dataset.state = 'closing'
    // Done with: a second Enter, or the next thing typed, must not land in a form that was already sent.
    const panel = el.querySelector<HTMLElement>('.modal-panel')
    panel?.toggleAttribute('inert', true)
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.close()
      delete el.dataset.state
      panel?.removeAttribute('inert')
      anims.forEach(a => a.cancel())
      setMounted(false)
      if (leaving) presence?.onExited()
    }
    // Animated in script, and closed when the animation has really finished: a timer would cut the fade short
    // whenever the page is busy and the first frame comes late.
    const ease = { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' as const }
    const anims = reducedMotion() ? [] : [
      el.animate([{ opacity: 1, scale: '1', translate: '0 0' }, { opacity: 0, scale: '0.97', translate: '0 4px' }], ease),
      el.animate([{ opacity: 1 }, { opacity: 0 }], { ...ease, pseudoElement: '::backdrop' }),
    ]
    if (anims.length) Promise.all(anims.map(a => a.finished)).then(finish, () => {})
    else finish()
    return () => { if (!done) { anims.forEach(a => a.cancel()); delete el.dataset.state; panel?.removeAttribute('inert') } }
  }, [open])

  useLayoutEffect(() => {
    const el = ref.current
    if (!open || !mounted || !el || el.open) return
    returnTo.current = document.activeElement as HTMLElement | null
    el.showModal()
    el.dataset.state = 'open'
    if (++openCount === 1) document.documentElement.classList.add('modal-open')
    const target = initialFocus?.current
      ?? el.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      ?? el.querySelector<HTMLElement>('.modal-body :is(input:not([type="hidden"]), textarea, select, [role="combobox"])')
      ?? el.querySelector<HTMLElement>('.modal-panel')
    target?.focus({ preventScroll: true })
    return () => {
      if (--openCount === 0) document.documentElement.classList.remove('modal-open')
      const back = returnTo.current
      if (back?.isConnected) requestAnimationFrame(() => back.focus({ preventScroll: true }))
    }
  }, [open, mounted])

  const onKeyDown = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== 'Tab') return
    const items = tabbables(e.currentTarget)
    if (!items.length) { e.preventDefault(); return }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === e.currentTarget.querySelector('.modal-panel'))) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus() }
  }

  const Body = onSubmit ? 'form' : 'div'
  return (
    <dialog ref={ref} className={cx('modal', `modal-${size}`, className)}
      aria-labelledby={label ? undefined : titleId} aria-label={label} aria-describedby={description ? descId : undefined}
      onCancel={e => { e.preventDefault(); if (dismissible) onClose() }}
      onKeyDown={onKeyDown}
      onPointerDown={e => { pressedBackdrop.current = e.target === ref.current }}
      onClick={e => { if (dismissible && pressedBackdrop.current && e.target === ref.current) onClose(); pressedBackdrop.current = false }}>
      {mounted && (
        <Presence.Provider value={null}><PortalProvider value={ref.current}>
          <div className="modal-panel" tabIndex={-1}>
            {bare ? children : <>
            <header className="modal-head">
              <div className="modal-titles">
                <h2 id={titleId}>{title}</h2>
                {description && <p id={descId} className="muted">{description}</p>}
              </div>
              {!hideClose && <IconButton small label="Close" tooltip={false} className="modal-close" onClick={onClose}><X size={16} /></IconButton>}
            </header>
            <Body className="modal-form" onSubmit={onSubmit as any} noValidate={onSubmit ? true : undefined}>
              {children && <ScrollArea className="modal-scroll" innerClassName="modal-body" focusable={false}>{children}</ScrollArea>}
              {footer && <footer className="modal-foot">{footer}</footer>}
            </Body>
            </>}
          </div>
        </PortalProvider></Presence.Provider>
      )}
    </dialog>
  )
}

/** The old API: a modal whose content brings its own heading and buttons. Prefer Modal. */
export function Dialog({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  return (
    <Modal open={open} onClose={onClose} title={label} label={label} className="modal-bare" bare>
      {children}
    </Modal>
  )
}

/** Confirmation for something destructive. Focus starts on Cancel, the safe choice. */
export function ConfirmModal({ open, onClose, onConfirm, title, description, confirmLabel, busy }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: ReactNode; description: ReactNode; confirmLabel: string; busy?: boolean
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} size="s" initialFocus={cancel}
      footer={<>
        <Button ref={cancel} variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="danger" solid loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </>} />
  )
}

