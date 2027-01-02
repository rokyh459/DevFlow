import { useEffect, useId } from 'react'
import { FolderOpen } from 'lucide-react'
import { local } from '@devflow/core/local/client'
import { ComputerPicker } from '@devflow/kit/computer/ComputerPicker'
import type { ProjectFolderProps } from '@devflow/kit/registry/parts'
import { Field, IconButton, Input, closeWindow, openWindow } from '@devflow/ui'

/** Asked in the form of a new project: a path to type, or to choose. */
export function NewFolder({ value, error, onChange }: ProjectFolderProps) {
  const id = `new-folder:${useId()}`
  // Without the form there is nothing left to choose it for.
  useEffect(() => () => closeWindow(id), [id])
  const choose = () => openWindow(close => (
    <ComputerPicker title="Code folder" what="folder" verb="Choose" from={value.trim() || null} close={close} browse={local.browse} onChoose={async ([path]) => onChange(path)} />
  ), { id, icon: <FolderOpen size={16} /> })
  return (
    <Field label="Code folder" error={error}>
      <Input className="mono" value={value} placeholder="Type or choose a path" spellCheck={false} autoComplete="off" onChange={e => onChange(e.target.value)}
        trailing={<IconButton small label="Choose folder" onClick={choose}><FolderOpen size={15} /></IconButton>} />
    </Field>
  )
}
