import { shows } from '@devflow/core/modules/flags'
import { scoreOf, wordsOf } from '@devflow/core/query'
import { every } from '@devflow/kit/registry/registry'
import { onPhone } from '@devflow/kit/routing/surface'
import type { SettingFind } from '@devflow/kit/settings/find'
import { PHONE_SETTINGS, SETTINGS_SECTIONS } from './settingsNav'
import { APP_FINDS } from './settingsFinds'

const MOST = 8
export const sectionsNow = () => SETTINGS_SECTIONS.filter(s => shows('settings', s.id) && (!onPhone() || PHONE_SETTINGS.includes(s.id)))
/** Every setting of what is on. */
export const findsNow = (): SettingFind[] => [...APP_FINDS, ...every('settingsFind').flatMap(f => f.items)].filter(f => shows('settings', f.section) && shows('settings', f.id))

interface Result { place: string; label: string; where?: string }
/** Pages and settings by their names, then by what else they are called. */
export function findSettings(q: string, sections = sectionsNow(), finds = findsNow()): Result[] {
  const words = wordsOf(q), nameOf = new Map<string, string>(sections.map(s => [s.id, s.label]))
  if (!words.length) return []
  return [
    ...sections.map(s => ({ place: s.id as string, label: s.label as string, where: undefined, score: scoreOf(words, { title: s.label, body: s.find }) * 1.5 })),
    ...finds.map(f => ({ place: `${f.section}/${f.id}`, label: f.label, where: nameOf.get(f.section), score: scoreOf(words, { title: f.label, body: `${f.find ?? ''} ${nameOf.get(f.section)}` }) })),
  ].filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, MOST)
}
