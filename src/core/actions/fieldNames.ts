/** What a person calls a field, where that isn't its own name. Apart, so pages can read it without every action. */
export const FIELD_NAMES: Record<string, string> = {
  routineId: 'routine', part: 'part of the day', minutes: 'length', remind: 'reminder', checkedBy: 'how it is checked off', endDate: 'last day',
  customStatus: 'status',
  projectId: 'project', folderId: 'folder', milestoneId: 'milestone', parentId: 'parent', phaseId: 'phase', taskId: 'task', blockedBy: 'dependencies',
  dueDate: 'due date', dueTime: 'due time', startDate: 'start date', targetDate: 'target date', finishLine: 'finish line', acceptance: 'acceptance list', body: 'text',
}
