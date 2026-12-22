import { Github, HardDrive, Images, type LucideIcon } from 'lucide-react'
import type { Doc } from '../../core/model/schemas'
import { keptIn, storeOf, type Store } from '../../core/model/store'

export const STORE_ICON: Record<Store, LucideIcon> = { github: Github, drive: HardDrive, photos: Images }

/** A tiny marker of where an attached file is kept; its tooltip says it in words. Nothing for what isn't a file. */
export function StoreMark({ doc, size = 13, className = '' }: { doc: Pick<Doc, 'file'>; size?: number; className?: string }) {
  if (!doc.file) return null
  const Icon = STORE_ICON[storeOf(doc)], label = keptIn(doc)
  return <span className={`store-mark ${className}`.trim()} role="img" aria-label={label} title={label} data-store={storeOf(doc)}><Icon size={size} aria-hidden /></span>
}
