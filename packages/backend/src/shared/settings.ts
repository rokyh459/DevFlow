import { PREFS_PATH, prefsFile, takePrefs } from '@devflow/core/notify/prefs'
import { MONEY_PREFS_PATH, moneyPrefsFile, takeMoneyPrefs } from '@devflow/core/money/prefs'
import { ROUTINE_PREFS_PATH, routinePrefsFile, takeRoutinePrefs } from '@devflow/core/routine/prefs'
import { SHORTCUTS_PATH, shortcutsFile, takeShortcuts } from '@devflow/core/shortcuts/prefs'
import { SKILLS_PATH, skillsFile, takeSkills } from '@devflow/core/skills/prefs'
import { RINGS_PATH, ringsFile, takeRings } from '@devflow/core/secrets/store'
import { MODULES_PATH, modulesFile, takeModules } from '@devflow/core/modules/flags'

/** The files of settings that go with the person, each taken in one setting at a time. */
export const SETTINGS: Record<string, { file(): Promise<string | null>; take(text: string, base: string | undefined): Promise<void> }> = {
  [PREFS_PATH]: { file: prefsFile, take: takePrefs },
  [ROUTINE_PREFS_PATH]: { file: routinePrefsFile, take: takeRoutinePrefs },
  [MONEY_PREFS_PATH]: { file: moneyPrefsFile, take: takeMoneyPrefs },
  [SKILLS_PATH]: { file: skillsFile, take: takeSkills },
  [MODULES_PATH]: { file: modulesFile, take: takeModules },
  [RINGS_PATH]: { file: ringsFile, take: takeRings },
  [SHORTCUTS_PATH]: { file: shortcutsFile, take: takeShortcuts },
}
