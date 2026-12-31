import { useState, type ReactNode } from 'react'
import { Code, Eye, Moon, Monitor, SunMedium } from 'lucide-react'
import { Card, CardHeader, Segmented } from '@devflow/ui'
import { Section } from './parts'

type Option = { value: string; label: ReactNode; icon?: ReactNode }
const count = (label: string, n: number): Option => ({ value: label, label: <>{label}<span className="tab-count">{n}</span></> })
const plain = (...labels: string[]): Option[] => labels.map(label => ({ value: label, label }))

const DAYS = [count('Today', 5), count('Tomorrow', 0), count('Done', 0)]
const THEMES: Option[] = [
  { value: 'light', label: 'Light', icon: <SunMedium size={14} /> }, { value: 'dark', label: 'Dark', icon: <Moon size={14} /> }, { value: 'system', label: 'System', icon: <Monitor size={14} /> },
]
const VIEWS: Option[] = [{ value: 'read', label: 'Read', icon: <Eye size={14} /> }, { value: 'code', label: 'Code', icon: <Code size={14} /> }]
const MANY = [count('Open', 128), count('In review', 12), count('Blocked', 3), count('Done', 1204), count('Everything', 1347)]

function Live({ options, label, size }: { options: Option[]; label: string; size?: 's' | 'm' }) {
  const [value, setValue] = useState(options[0].value)
  return <Segmented label={label} size={size} options={options} value={value} onChange={setValue} />
}

/** The segmented control in the places it is used: beside a title, in a toolbar, in a form, and with too many to fit. */
export function Switches() {
  return (
    <Section id="ds-segmented-control" title="Segmented control" description="One of a few, all in view. Click, or use ← and →.">
      <Card>
        <CardHeader title="Your tasks" level={3} actions={<Live size="s" label="Days" options={DAYS} />} />
        <div className="ds-stack">
          <div className="ds-row">
            <Live size="s" label="Look" options={THEMES} />
            <Live size="s" label="File view" options={VIEWS} />
            <Live label="Period" options={plain('Day', 'Week', 'Month')} />
          </div>
          <div className="ds-narrow"><Live size="s" label="Statuses" options={MANY} /></div>
        </div>
      </Card>
    </Section>
  )
}
