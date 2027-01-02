import { useRef, useState } from 'react'
import { FileText, Paperclip, X } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'
import { useRows } from '@devflow/kit/data/hooks'
import { attachFiles } from '@devflow/kit/files/attach'
import { href } from '@devflow/kit/routing/router'
import type { Doc } from '@devflow/core/model/schemas'
import { Button, IconButton } from '@devflow/ui'

/** Photos and files kept with a transaction. They are not listed in Docs. */
export function Receipts({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), docs = useRows<Doc>('docs', false)
  const add = async (files: File[]) => {
    if (!files.length) return
    setBusy(true)
    try { onChange([...ids, ...(await attachFiles(null, files, undefined, undefined, undefined, undefined, { embed: true })).map(d => d.id)]) } finally { setBusy(false) }
  }
  return (
    <div className="money-receipts">
      {ids.map(id => {
        const name = docs?.find(d => d.id === id && !d.deletedAt)?.title ?? 'Deleted file'
        return <span key={id}><FileText size={14} aria-hidden="true" />{isOn('docs') ? <a href={href(`inbox/docs/${id}`)}>{name}</a> : name}
          <IconButton small label={`Remove ${name}`} onClick={() => onChange(ids.filter(x => x !== id))}><X size={13} /></IconButton></span>
      })}
      <input ref={input} type="file" hidden multiple accept="image/*,application/pdf" aria-label="Receipt" onChange={e => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
      <Button size="s" icon={<Paperclip size={14} />} loading={busy} onClick={() => input.current?.click()}>Add a receipt</Button>
    </div>
  )
}
