import { useUi } from '@devflow/kit/data/state'
import { Page } from '@devflow/kit/layout/Page'
import { Segmented } from '@devflow/ui'
import { SunMedium, Moon, Monitor } from 'lucide-react'
import { Basics } from './sandbox/Basics'
import { Data } from './sandbox/Data'
import { Icons } from './sandbox/Icons'
import { Inputs } from './sandbox/Inputs'
import { Messages } from './sandbox/Messages'
import { Switches } from './sandbox/Switches'
import './sandbox/sandbox.css'

const SECTIONS = [
  'Icons', 'Foundations', 'Page headers', 'Buttons', 'Tooltips', 'Menus', 'Badges', 'Lists', 'Tables',
  'Tabs', 'Cards', 'Segmented control', 'Fields', 'Dropdowns', 'Choices', 'Feedback', 'Content', 'Windows and questions', 'Scrolling',
]

/**
 * The sandbox: every reusable piece of DevFlow's UI, live, in each of its states. Design changes are made and
 * judged here first (both themes: the switch in the header), then every screen gets them through the shared
 * components in packages/ui/src. If a screen needs something that isn't here, it's added here first.
 */
export function Sandbox() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)

  return (
    <Page title="Sandbox"
      subtitle="Every reusable piece of the UI, live and in each state. Perfect a design here; every screen uses these same components (packages/ui/src), so it changes everywhere."
      actions={<Segmented size="s" label="Theme" value={theme} onChange={v => setTheme(v as typeof theme)}
        options={[{ value: 'light', label: 'Light', icon: <SunMedium size={14} /> }, { value: 'dark', label: 'Dark', icon: <Moon size={14} /> }, { value: 'system', label: 'System', icon: <Monitor size={14} /> }]} />}>
      <nav className="ds-toc sticky-head" aria-label="On this page">
        {SECTIONS.map(s => { const id = `ds-${s.toLowerCase().replace(/\s+/g, '-')}`; return <a key={s} href={`#${id}`} onClick={e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }) }}>{s}</a> })}
      </nav>
      <Icons />
      <Basics />
      <Data />
      <Switches />
      <Inputs />
      <Messages />
    </Page>
  )
}
