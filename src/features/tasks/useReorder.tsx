import React, { useState } from 'react'
import { dropOrder } from '../../core/model/order'
import type { Task } from '../../core/model/schemas'
import { act } from '../../app/hooks'

export const DRAG_TASK = 'text/devflow-task'

/** Puts a task before or after another of its list, with `patch` when it changes column too. `all`: every task of the project. */
export async function placeTask(all: readonly Task[], list: readonly Task[], id: string, target: string, after: boolean, patch: Partial<Task> = {}) {
  const place = dropOrder(list.some(t => t.id === id) ? list : [...list, all.find(t => t.id === id)!], id, target, after)
  if (!place && !Object.keys(patch).length) return
  if (place && 'ids' in place) {
    // No room between the two: the whole project gets new places, in the order it had.
    const whole = [...all].sort((a, b) => a.order - b.order).map(t => t.id).filter(x => x !== id)
    whole.splice(whole.indexOf(target) + (after ? 1 : 0), 0, id)
    if (!await act('task.reorder', { ids: whole }, { quiet: true })) return
    if (Object.keys(patch).length) await act('task.update', { id, ...patch }, { quiet: true })
    return
  }
  await act('task.update', { id, ...patch, ...place }, { quiet: true })
}

/** Rows that can be dragged to another place among those of the same list. `listOf` gives a row's list as it is shown, `place` puts it there. */
export function useReorder<T extends { id: string; order: number }>(on: boolean, all: readonly T[], listOf: (t: T) => readonly T[], place: (all: readonly T[], list: readonly T[], id: string, target: string, after: boolean) => unknown) {
  const [moving, setMoving] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)
  const end = () => { setMoving(null); setOver(null) }
  const drag = (t: T): (React.HTMLAttributes<HTMLElement> & { 'data-drop'?: string }) | undefined => {
    if (!on) return undefined
    const fits = !!moving && moving !== t.id && listOf(t).some(x => x.id === moving)
    return {
      draggable: true, 'data-drop': fits && over?.id === t.id ? (over.after ? 'after' : 'before') : undefined,
      onDragStart: e => { e.stopPropagation(); e.dataTransfer.setData(DRAG_TASK, t.id); e.dataTransfer.effectAllowed = 'move'; setMoving(t.id) },
      onDragEnd: end,
      onDragOver: e => {
        if (!fits) return
        e.preventDefault(); e.stopPropagation()
        const r = e.currentTarget.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2
        if (over?.id !== t.id || over.after !== after) setOver({ id: t.id, after })
      },
      onDrop: e => {
        if (!fits || !moving) return
        e.preventDefault(); e.stopPropagation()
        const r = e.currentTarget.getBoundingClientRect()
        void place(all, listOf(t), moving, t.id, e.clientY > r.top + r.height / 2)
        end()
      },
    }
  }
  /** One place up or down, for the menu. Undefined where it can't go. */
  const step = (t: T) => {
    if (!on) return undefined
    const list = listOf(t), i = list.findIndex(x => x.id === t.id)
    if (i < 0 || list.length < 2) return undefined
    return {
      up: i > 0 ? () => place(all, list, t.id, list[i - 1].id, false) : undefined,
      down: i < list.length - 1 ? () => place(all, list, t.id, list[i + 1].id, true) : undefined,
    }
  }
  return { drag, step }
}
