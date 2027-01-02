import { navigate } from '@devflow/kit/routing/router'
import { Segmented } from '@devflow/ui'

export const Views = ({ now }: { now: 'all' | 'checkup' }) => (
  <Segmented size="s" label="View" value={now} onChange={v => navigate(v === 'all' ? 'passwords' : 'passwords/checkup')} options={[{ value: 'all', label: 'All' }, { value: 'checkup', label: 'Checkup' }]} />
)
