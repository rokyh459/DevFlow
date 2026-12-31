import type { SettingFind } from '@devflow/kit/settings/find'

const of = (tab: string, list: Omit<SettingFind, 'section' | 'tab'>[]): SettingFind[] => list.map(s => ({ ...s, section: 'routine', tab }))

/** Routine's settings, by the part of it that has to be on. */
export const ROUTINE_FINDS: { module: string; items: SettingFind[] }[] = [
  { module: 'routine', items: of('day', [
    { id: 'week-start', label: 'The week starts on', find: 'first day monday sunday' },
    { id: 'weekend', label: 'Your weekend', find: 'days off saturday sunday' },
    { id: 'day-ends', label: 'The day ends at', find: 'midnight night late', more: true },
    { id: 'day-parts', label: 'Parts of the day', find: 'morning afternoon evening starts at', more: true },
    { id: 'snooze', label: 'Snooze for', find: 'later means reminder minutes', more: true },
  ]) },
  { module: 'routine.calendar', items: of('day', [{ id: 'routine-calendar', label: 'Routines in Google Calendar', find: 'sync' }]) },
  { module: 'routine.streaks', items: of('day', [
    { id: 'streak-skips', label: 'Skipping keeps a streak', find: 'pause', more: true },
    { id: 'streak-grace', label: 'Missed days allowed', find: 'misses a streak forgives grace', more: true },
    { id: 'streak-reminder', label: 'Streak reminder', find: 'tell about streaks at', more: true },
  ]) },
  { module: 'routine.plan', items: of('planning', [
    { id: 'working-hours', label: 'Working hours', find: 'work office day start end hours to plan from until' },
    { id: 'unfinished', label: 'Unfinished tasks', find: 'what you didn’t finish move leave ask' },
    { id: 'block-length', label: 'Usual length of a block', find: 'a new block minutes duration', more: true },
    { id: 'plan-events', label: 'Show Google Calendar events', find: 'meetings', more: true },
  ]) },
  { module: 'routine.journal', items: of('journal', [
    { id: 'journal-day', label: 'Daily reminder', find: 'remind me to look back on the day review' },
    { id: 'journal-week', label: 'Weekly reminder', find: 'remind me to look back on the week review' },
    { id: 'journal-mood', label: 'Ask for your mood', more: true },
    { id: 'journal-energy', label: 'Ask for your energy', more: true },
    { id: 'journal-day-questions', label: 'Questions for a day', find: 'review prompts', more: true },
    { id: 'journal-week-questions', label: 'Questions for a week', find: 'review prompts', more: true },
  ]) },
  { module: 'routine.timer', items: of('timer', [
    { id: 'timer-work', label: 'Work', find: 'focus timer pomodoro a round of work minutes' },
    { id: 'timer-short', label: 'Short break', find: 'focus timer pomodoro' },
    { id: 'timer-long', label: 'Long break', find: 'focus timer pomodoro' },
    { id: 'timer-rounds', label: 'Rounds before a long break', find: 'focus timer pomodoro', more: true },
    { id: 'timer-auto-break', label: 'Start breaks by themselves', find: 'focus timer automatic', more: true },
    { id: 'timer-auto-work', label: 'Start work after a break', find: 'focus timer automatic by itself', more: true },
    { id: 'timer-auto-step', label: 'Start steps by themselves', find: 'guided run automatic', more: true },
  ]) },
]
