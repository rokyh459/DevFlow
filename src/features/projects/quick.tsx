import React from 'react'
import { CircleDot, Pin, PinOff } from 'lucide-react'
import type { Project } from '../../core/model/schemas'
import { act } from '../../app/hooks'
import type { MenuEntry } from '../../ui'
import { NEW_STATUS, statusForm, statusPatch, statusValue, useStatusChoices, useStatuses } from '../statuses/status'

const STATUS = 'status:'

/** Pinning a project and changing its status, for every menu a project has: the sidebar's, its card's and its page's. */
export function useProjectQuick(project: Project | undefined): { items: MenuEntry[]; /** False when the choice wasn't one of these. */ pick: (value: string) => boolean } {
  const mine = useStatuses(), choices = useStatusChoices('project')
  if (!project) return { items: [], pick: () => false }
  const { id } = project, now = statusValue(project, mine)
  return {
    items: [
      { value: 'pin', label: project.pinned ? 'Unpin' : 'Pin to the top', icon: project.pinned ? <PinOff size={14} /> : <Pin size={14} /> },
      { value: 'status', label: 'Change status', icon: <CircleDot size={14} />, items: [
        ...choices.map(c => ({ value: STATUS + c.value, label: c.label, icon: c.icon, checked: c.value === now })),
        'divider', { ...NEW_STATUS, value: STATUS + NEW_STATUS.value },
      ] },
    ],
    pick: value => {
      if (value === 'pin') { void act('project.update', { id, pinned: !project.pinned }, { quiet: true }); return true }
      if (!value.startsWith(STATUS)) return false
      const choice = choices.find(c => STATUS + c.value === value)
      if (!choice) statusForm('project', { base: project.status, then: s => act('project.update', { id, customStatus: s.id }) })
      else if (choice.value !== now) void act('project.update', { id, ...statusPatch(choice) })
      return true
    },
  }
}
