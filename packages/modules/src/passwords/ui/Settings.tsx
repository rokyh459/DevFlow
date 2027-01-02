import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { Button, Dropdown } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { getLockMinutes, lock, LOCK_CHOICES, setLockMinutes } from '../store/lock'
import { startAgain } from '../store/master'
import { openCategory } from './categories'
import { saving, useGate, useOthers, usePasswords } from './data'
import { openExport } from './Export'
import { openImport } from './Import'
import { Locked } from './Locked'
import { openChange, openJoin, openRecovery } from './MasterForms'
import { SetUp } from './SetUp'
import './passwords.css'

export function PasswordsPanel() {
  const gate = useGate()
  return <SetSection id="passwords" title="Passwords"><div className="set-body pw" data-private>
    {gate === 'new' ? <SetUp /> : gate === 'locked' ? <><Locked /><Again /></> : gate === 'open' && <Panel />}
  </div></SetSection>
}

function Panel() {
  const data = usePasswords(), others = useOthers(), [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => { void getLockMinutes().then(setMinutes) }, [])
  return <>
    <SetGroup id="passwords-lock">
      <SetRow title="Lock after"><Dropdown size="s" label="Lock after" value={minutes === null ? null : String(minutes)} options={LOCK_CHOICES.map(m => ({ value: String(m),
        label: m === 60 ? '1 hour' : `${m} min` }))}
        onChange={v => { if (v) { setMinutes(Number(v)); void setLockMinutes(Number(v)) } }} /></SetRow>
      {/* With several, a new one has to take the place of all of them. */}
      <SetRow title="Master password"><Button size="s" onClick={others ? openJoin : openChange}>Change</Button></SetRow>
      <SetRow title="Recovery key" hint="The one you have stops working"><Button size="s" onClick={others ? openJoin : openRecovery}>Make a new one</Button></SetRow>
      <SetRow title="Lock now"><Button size="s" onClick={() => void lock()}>Lock</Button></SetRow>
    </SetGroup>
    <SetGroup id="passwords-categories" title="Categories" actions={<Button size="s" icon={<Plus size={13} />} aria-label="Add a category" onClick={() => openCategory()}>Add</Button>}>
      {!!data?.categories.length && <div className="pw-chips">{data.categories.map(c => <button key={c.id} type="button" aria-label={`Edit ${c.entry.title}`} onClick={() => openCategory(c)}>
        <span aria-hidden="true">{c.entry.icon}</span>{c.entry.title}</button>)}</div>}
    </SetGroup>
    <SetGroup id="passwords-files" title="Files">
      <SetRow title="Import"><Button size="s" onClick={openImport}>Import</Button></SetRow>
      <SetRow title="Export"><Button size="s" onClick={openExport}>Export</Button></SetRow>
    </SetGroup>
    <SetGroup title="What this can’t protect from">
      <SetRow title="Malware on this device" hint="It can read what is open, and a clipboard history keeps what was copied." />
      <SetRow title="Old backups" hint="GitHub keeps earlier copies. If an old master password leaked, change the passwords themselves." />
      <SetRow title="Who can write to your backup" 
        hint="They can delete passwords or bring back older ones, not read or alter them. They see how many there are, when they changed and in which project." />
    </SetGroup>
    <Again />
  </>
}

const Again = () => <SetGroup id="passwords-again"><SetRow title="Delete all passwords" hint="For when neither the master password nor the recovery key is left.">
  <Button size="s" variant="danger" onClick={() => confirmAction('Delete all passwords?', 'Every password and project credential in this workspace is gone for good, on every device.',
    'Delete all', () => saving(startAgain))}>Delete all</Button>
</SetRow></SetGroup>
