import { CalendarClock, Timer } from 'lucide-react'
import type { UiPart } from '@devflow/kit/registry/parts'
import { ROUTINE_FINDS } from './settings/find'

const forms = () => import('./forms')

export const routineUi: UiPart = {
  pages: { routine: () => import('./Pages').then(m => m.RoutinePages) },
  settings: { routine: () => import('./Settings').then(m => m.RoutinePanel) },
  settingsFind: ROUTINE_FINDS,
  commands: {
    focus: () => import('./Focus').then(m => m.openFocus()),
    'new.habit': () => forms().then(m => m.openHabit()),
    'new.routine': () => forms().then(m => m.openRoutine()),
    'new.template': () => import('./Templates').then(m => m.openTemplate()),
    'new.block': () => import('./BlockForm').then(m => m.openBlock()),
    'new.journal': () => import('./Journal').then(m => m.openJournal()),
  },
  windows: {
    'plan-block': () => import('./BlockForm'),
    routine: () => import('./forms'),
    habit: () => import('./forms'),
    'habit-history': () => import('./forms'),
    'routine-template': () => import('./Templates'),
    'routine-template-edit': () => import('./Templates'),
  },
  home: [{ module: 'routine', load: () => import('./HomeCard').then(m => m.RoutineCard) }],
  corner: [{ module: 'routine.timer', load: () => import('./Focus').then(m => m.TimerPill) }],
  taskActions: [
    { module: 'routine.plan', value: 'plan', label: 'Plan time for it…', icon: CalendarClock, run: t => import('./BlockForm').then(m => m.openBlock({ taskId: t.id, title: t.title })) },
    { module: 'routine.timer', value: 'focus', label: 'Focus on it…', icon: Timer, run: t => import('./Focus').then(m => m.openFocus({ taskId: t.id, title: t.title })) },
  ],
  search: [{ module: 'routine', load: () => import('./search').then(m => m.routineEntries) }],
}
