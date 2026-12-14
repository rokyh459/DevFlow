import { describe, expect, it } from 'vitest'
import { buildReport, periodFor } from '../src/features/reports/reportData'
import { renderReportHtml } from '../src/features/reports/reportPdf'

const base = { workspaceId: 'w', createdAt: '2026-12-01T09:00:00', updatedAt: '2026-12-08T09:00:00', createdBy: null, updatedBy: null, via: 'ui' as const, deletedAt: null }
const task = (id: string, over: object) => ({ ...base, id, title: id, description: '', status: 'Todo', priority: 'Medium', projectId: 'p1', parentId: null, milestoneId: null, assignees: [], dueDate: null, today: false, inbox: false, sourceUrl: null, links: [], order: 0, completedAt: null, timerResetAt: null, ...over }) as any

describe('reports', () => {
  it('finds Monday-to-Sunday weeks and calendar months', () => {
    expect(periodFor('week', 0, '2026-12-14')).toMatchObject({ from: '2026-12-14', to: '2026-12-21', slug: '2026-W51', label: 'Week 51 · Dec 14 – 20, 2026' })
    expect(periodFor('week', 1, '2026-12-13')).toMatchObject({ from: '2026-11-30', to: '2026-12-07' })
    expect(periodFor('month', 1, '2026-01-10')).toMatchObject({ from: '2025-12-01', to: '2026-01-01', slug: '2025-12' })
  })

  it('groups completed tasks and time by project', () => {
    const r = buildReport(periodFor('week', 0, '2026-12-09'), {
      tasks: [task('a', { status: 'Done', completedAt: '2026-12-08T10:00:00' }), task('b', { status: 'Done', completedAt: '2026-11-20T10:00:00' }), task('c', { status: 'In Progress' })],
      bugs: [], milestones: [],
      projects: [{ ...base, id: 'p1', name: 'Site <redesign>', description: '', status: 'Active', category: 'Business', priority: 'High', color: null, repoFullName: null }] as any,
      entries: [{ ...base, id: 'e', taskId: 'c', projectId: null, startAt: '2026-12-09T09:00:00', endAt: '2026-12-09T11:30:00', note: '', kind: 'timer', minutes: null }] as any,
      now: Date.parse('2026-12-12T12:00:00'),
    })
    expect(r.totals).toMatchObject({ completed: 1, ms: 2.5 * 3_600_000, projects: 1 })
    expect(r.projects[0].completed.map(t => t.id)).toEqual(['a'])
    expect(r.projects[0].inProgress.map(t => t.id)).toEqual(['c'])
    const html = renderReportHtml(r, { workspace: 'Acme', key: id => id })
    expect(html).toContain('Site &lt;redesign&gt;')
    expect(html).toContain('2h 30m')
  })
})
