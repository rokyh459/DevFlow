import { useEffect, type ReactNode } from 'react'
import { openWindow } from '@devflow/ui'
import { useLock } from '../store/lock'

/** A window that is gone the moment it locks, and that no picture of the page has. */
export const openPrivate = (content: (close: () => void) => ReactNode, options: { id?: string; icon: ReactNode }) =>
  openWindow(close => <WhileOpen close={close}>{content(close)}</WhileOpen>, { ...options, private: true })

function WhileOpen({ close, children }: { close: () => void; children: ReactNode }) {
  const open = useLock(s => !!s.keys)
  useEffect(() => { if (!open) close() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return open ? <>{children}</> : null
}
