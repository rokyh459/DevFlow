import { useState } from 'react'
import { Download } from 'lucide-react'
import { sealFile } from '@devflow/core/secrets/file'
import { toCsv } from '@devflow/core/secrets/import'
import { masterProblem } from '@devflow/core/secrets/strength'
import { download, todayIso } from '@devflow/kit/data/format'
import { Button, Field, Segmented, WindowForm } from '@devflow/ui'
import { usePasswords } from './data'
import { said } from './Locked'
import { askMaster } from './MasterForms'
import { openPrivate } from './Private'
import { SecretInput } from './SecretField'

export const openExport = () => askMaster('Export passwords', () => openPrivate(close => <Export close={close} />, { id: 'passwords-export', icon: <Download size={16} /> }))

function Export({ close }: { close: () => void }) {
  const data = usePasswords(), [as, setAs] = useState<'sealed' | 'csv'>('sealed'), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const save = async () => {
    if (!data) return
    setBusy(true); setError('')
    try {
      const name = `passwords-${todayIso()}`
      if (as === 'csv') download(`${name}.csv`, toCsv(data.own.map(i => i.entry)), 'text/csv')
      else {
        const problem = await masterProblem(password)
        if (problem) throw new Error(problem)
        download(`${name}.json`, await sealFile([...data.categories, ...data.own], password), 'application/json')
      }
      close()
    } catch (e) { setError(said(e)); setBusy(false) }
  }
  return (
    <WindowForm title="Export passwords" onSubmit={e => { e.preventDefault(); void save() }} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant={as === 'csv' ? 'danger' : 'primary'} solid={as === 'csv'} loading={busy} disabled={!data || (as === 'sealed' && !password)}>Export</Button></>}>
      <Segmented label="Kind of file" value={as} onChange={setAs} options={[{ value: 'sealed', label: 'Encrypted' }, { value: 'csv', label: 'CSV, readable' }]} />
      {as === 'sealed' ? <Field label="A password for the file" error={error || undefined}><SecretInput autoFocus value={password} onChange={e => { setPassword(e.target.value); setError('') }} /></Field>
        : <div className="notice red" role="alert"><div>Anyone with this file can read every password in it. Only what has a password is in it: no cards or notes.</div></div>}
    </WindowForm>
  )
}
