import React from 'react'
import { DEFAULT_ROUTINE_PREFS, type RoutinePrefs } from '@devflow/core/routine/prefs'
import { act } from '@devflow/kit/data/hooks'
import { resetSetting } from '@devflow/kit/settings/reset'
import { SetRow } from '@devflow/ui/SettingRows'
import { Select, Switch } from '@devflow/ui'
import { useRoutinePrefs } from '../shared'

/** One setting by its name: `dayEnds`, `plan.from`. */
type Path = { [K in keyof RoutinePrefs]: RoutinePrefs[K] extends string | number | readonly unknown[] ? K : `${K}.${keyof RoutinePrefs[K] & string}` }[keyof RoutinePrefs]
type Tree = Record<string, unknown>

/** Only these settings, as the patch that sets them. */
function patchOf(prefs: RoutinePrefs, paths: readonly Path[]): Tree {
  const out: Tree = {}
  for (const path of paths) {
    const [group, key] = path.split('.'), from = (prefs as unknown as Tree)[group]
    out[group] = key ? { ...(out[group] as Tree | undefined), [key]: (from as Tree)[key] } : from
  }
  return out
}

/** Days are the same ones in any order. */
const same = (a: Tree, b: Tree) => { const say = (t: Tree) => JSON.stringify(t, (_, v: unknown) => (Array.isArray(v) && typeof v[0] === 'number' ? [...v].sort() : v)); return say(a) === say(b) }

/** The routine's settings, what changes them, and what puts some back: nothing while they are as they came. */
export function useRoutineSettings() {
  const prefs = useRoutinePrefs(), set = (patch: object) => act('routine.prefs.update', patch, { quiet: true })
  const reset = (name: string, ...paths: Path[]) => {
    const now = patchOf(prefs, paths), usual = patchOf(DEFAULT_ROUTINE_PREFS, paths)
    return same(now, usual) ? undefined : resetSetting(name, () => set(usual), () => set(now))
  }
  return { prefs, set, reset }
}

/** One of the usual lengths, or the one that is set. */
export function Pick({ label, value, of, unit = 'min', onChange }: { label: string; value: number; of: number[]; unit?: string; onChange: (v: number) => void }) {
  const all = of.includes(value) ? of : [...of, value].sort((a, b) => a - b)
  return <Select size="s" label={label} value={String(value)} options={all.map(n => ({ value: String(n), label: `${n} ${unit}`.trim() }))} onChange={v => v && onChange(Number(v))} />
}

export function SwitchRow({ title, checked, onChange, ...row }: Omit<React.ComponentProps<typeof SetRow>, 'title' | 'children'> & { title: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <SetRow title={title} {...row}><Switch label={title} checked={checked} onChange={onChange} /></SetRow>
}
