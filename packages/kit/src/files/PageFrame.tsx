import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { usesKit, withKit } from '@devflow/core/docs/pageKit'

export interface PageFrameHandle { print: () => void }

/**
 * A web page with its own HTML, CSS and JavaScript, run in DevFlow's sandbox page: a separate origin with no
 * extension APIs, so its scripts can't read or change anything in DevFlow. Pages that follow
 * prefers-color-scheme get the app's theme. A page with <meta name="devflow-kit"> gets DevFlow's own look.
 */
export const PageFrame = forwardRef<PageFrameHandle, { html: string; title: string; className?: string; /** As tall as what it shows (mail), instead of a box that scrolls. */ fit?: boolean }>(function PageFrame({ html, title, className, fit }, ref) {
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const [kitted, setKitted] = useState<{ of: string; page: string } | null>(null)
  useEffect(() => {
    if (!usesKit(html)) return
    let here = true
    void withKit(html, true).then(page => { if (here) setKitted({ of: html, page }) })
    return () => { here = false }
  }, [html])
  /** Null while the page's kit is fetched. */
  const page = !usesKit(html) ? html : kitted?.of === html ? kitted.page : null
  const show = () => page !== null && frame.current?.contentWindow?.postMessage({ type: 'devflow-show', html: page, title, fit }, '*')
  useImperativeHandle(ref, () => ({ print: () => frame.current?.contentWindow?.postMessage({ type: 'devflow-print' }, '*') }), [])
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      if (e.data?.type === 'devflow-height' && fit && frame.current) { frame.current.style.height = `${Math.min(Number(e.data.height) || 0, 20000)}px`; return }
      if (e.data?.type !== 'devflow-sandbox-ready') return
      ready.current = true
      show()
    }
    addEventListener('message', onMessage)
    return () => removeEventListener('message', onMessage)
  }, [page, title])
  useEffect(() => { if (ready.current) show() }, [page, title])
  // The manifest makes sandbox.html a sandbox in the extension; the attribute does the same where there is no manifest
  // (the desktop app), so the author's HTML never shares DevFlow's origin. Same flags as the manifest's.
  return <iframe ref={frame} className={`page-frame ${className ?? ''}`} src="sandbox.html" title={title} data-testid="page-doc"
    sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" />
})
