import type { ReactNode } from 'react'
import { Art } from '@devflow/ui/Art'

/** What stands in front of Passwords: to set the master password, to keep the recovery key and to unlock. */
export const Gate = ({ title, about, children }: { title: string; about?: string; children: ReactNode }) => (
  <section className="pw-door">
    <Art name="locked" />
    <header><h2>{title}</h2>{about && <p>{about}</p>}</header>
    {children}
  </section>
)
