import { Check, Palette, PanelLeft, SunMoon } from 'lucide-react'
import { PALETTES, useUi, type Theme } from '@devflow/kit/data/state'
import { editSidebar } from '@devflow/kit/routing/useNavLayout'
import { onPhone } from '@devflow/kit/routing/surface'
import { resetSetting } from '@devflow/kit/settings/reset'
import { Button, Segmented } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'

const USUAL = PALETTES[0].value

/** The colour themes, each shown as a small DevFlow in its colours. It changes at once. */
function PalettePicker() {
  const { palette, setPalette } = useUi()
  return (
    <fieldset className="palette-list">
      <legend className="visually-hidden">Colour theme</legend>
      {PALETTES.map(p => (
        <label key={p.value} className="palette-option">
          <input type="radio" name="palette" value={p.value} checked={palette === p.value} onChange={() => setPalette(p.value)} />
          <span className="palette-view" data-palette={p.value} aria-hidden="true"><span className="palette-side"><i /><i /><i /><i /></span><span className="palette-page"><i /><b /><i /></span></span>
          <span className="palette-name">{p.label}<Check size={14} strokeWidth={2.5} aria-hidden="true" /></span>
        </label>
      ))}
    </fieldset>
  )
}

export function AppearancePanel() {
  const theme = useUi(s => s.theme)
  const setTheme = useUi(s => s.setTheme)
  const { palette, setPalette } = useUi()
  return (
    <SetSection id="appearance" title="Appearance">
      <SetGroup>
        <SetRow id="theme" icon={<SunMoon size={16} />} title="Light or dark" onReset={theme === 'system' ? undefined : resetSetting('Light or dark', () => setTheme('system'), () => setTheme(theme))}>
          <Segmented<Theme> size="s" label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} />
        </SetRow>
        <SetRow id="palette" icon={<Palette size={16} />} title="Colour theme"
          onReset={palette === USUAL ? undefined : resetSetting('The colour theme', () => setPalette(USUAL), () => setPalette(palette))} below={<PalettePicker />} />
        {!onPhone() && <SetRow id="sidebar" icon={<PanelLeft size={16} />} title="Sidebar">
          <Button size="s" onClick={() => editSidebar()}>Edit sidebar</Button>
        </SetRow>}
      </SetGroup>
    </SetSection>
  )
}
