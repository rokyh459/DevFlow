import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Doc } from '@devflow/core/model/schemas'
import { db } from '@devflow/core/database/db'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { loadFromGoogle } from '@devflow/core/google/files'
import { MAX_PICTURE, isPicture, keptThumb, knownThumb, makeThumb, pictureType } from '@devflow/core/media/thumb'
import { cx, useGhosted } from '@devflow/ui'
import { useHoldSnapshot } from '../routing/snapshot'

/** A picture to show small. `id` changes when the picture does. */
export interface Picture { id: string; read: () => Promise<Blob> }

/**
 * What a file in a list starts with: the picture itself, small, or its icon when it isn't one (or can't be read).
 * Both take the same room, so names line up and nothing moves when the picture comes. Read only when it is about to be seen.
 */
export function Thumb({ picture, icon, className }: { picture?: Picture | null; icon: ReactNode; className?: string }) {
  const box = useRef<HTMLSpanElement>(null), ghosted = useGhosted(), id = ghosted ? null : picture?.id ?? null
  const [got, setGot] = useState<{ id: string | null; src?: string | null; looked: boolean }>({ id: null, looked: false })
  const src = id === null ? null : got.id === id && got.src !== undefined ? got.src : knownThumb(id)
  useHoldSnapshot(id !== null && src === undefined && !(got.id === id && got.looked))
  useEffect(() => {
    if (id === null || knownThumb(id) !== undefined) return
    let live = true, io: IntersectionObserver | undefined
    void keptThumb(id).then(kept => {
      if (!live) return
      setGot({ id, src: kept, looked: true })
      if (kept !== undefined || !box.current) return
      io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return
        io?.disconnect()
        // Not read (offline, no access): the icon stays, and the next visit tries again.
        makeThumb(id, picture!.read, () => live).then(made => { if (live) setGot({ id, src: made, looked: true }) }, () => {})
      }, { rootMargin: '200px' })
      io.observe(box.current)
    })
    return () => { live = false; io?.disconnect() }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={box} className={cx('thumb', className)} aria-hidden="true">{src ? <img src={src} alt="" draggable={false} /> : icon}</span>
}

/** The picture in an attached file, from this computer or from Google. */
export function docPicture(doc: Doc | null | undefined): Picture | null {
  const f = doc?.file
  if (!doc || !f || doc.format !== 'file' || !isPicture(f.name, f.mime) || f.size > MAX_PICTURE) return null
  return { id: `doc:${doc.id}:${doc.updatedAt}`, read: async () => new Blob([base64ToBytes((await db.files.get(doc.id))?.data ?? await loadFromGoogle(doc)) as BlobPart], { type: pictureType(f.name, f.mime) }) }
}
