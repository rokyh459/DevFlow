import { create } from 'zustand'
import { db } from '../database/db'

export const useDevFlowStore = create((set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  projects: [],
  tasks: [],
  notes: [],
  bugs: [],
  timeEntries: [],
  loading: true,
  activePage: 'Dashboard',

  load: async () => {
    set({ loading: true })
    let [workspaces] = await Promise.all([db.workspaces.toArray()])
    if (!workspaces.length) {
      const now = new Date().toISOString()
      await db.workspaces.add({
        name: 'Personal',
        icon: 'P',
        description: 'Personal development workspace',
        createdAt: now,
        updatedAt: now,
      })
      workspaces = await db.workspaces.toArray()
    }

    let activeWorkspaceId = null
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const stored = await chrome.storage.local.get('devflow_active_workspace')
      activeWorkspaceId = stored.devflow_active_workspace
    }
    if (!workspaces.some(w => w.id === activeWorkspaceId)) {
      activeWorkspaceId = workspaces[0].id
    }

    for (const tableName of ['projects', 'tasks', 'notes', 'bugs', 'timeEntries']) {
      const legacyRecords = await db.table(tableName).filter(record => record.workspaceId == null).toArray()
      await Promise.all(legacyRecords.map(record =>
        db.table(tableName).update(record.id, { workspaceId: activeWorkspaceId })
      ))
    }
    const [projects, tasks, notes, bugs, timeEntries] = await Promise.all([
      db.projects.where('workspaceId').equals(activeWorkspaceId).toArray(),
      db.tasks.where('workspaceId').equals(activeWorkspaceId).toArray(),
      db.notes.where('workspaceId').equals(activeWorkspaceId).toArray(),
      db.bugs.where('workspaceId').equals(activeWorkspaceId).toArray(),
      db.timeEntries.where('workspaceId').equals(activeWorkspaceId).toArray(),
    ])
    set({ workspaces, activeWorkspaceId, projects, tasks, notes, bugs, timeEntries, loading: false })
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({
        devflow_active_workspace: activeWorkspaceId,
        devflow_popup_overview: {
          workspace: workspaces.find(w => w.id === activeWorkspaceId)?.name || 'Personal',
          projects: projects.length,
          tasks: tasks.length,
          completed: tasks.filter(t => t.status === 'Done').length,
        },
      })
    }
  },

  switchWorkspace: async (activeWorkspaceId) => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ devflow_active_workspace: activeWorkspaceId })
    }
    await get().load()
  },

  addWorkspace: async (data) => {
    const now = new Date().toISOString()
    const id = await db.workspaces.add({
      ...data,
      icon: data.name?.slice(0, 1).toUpperCase(),
      createdAt: now,
      updatedAt: now,
    })
    await get().switchWorkspace(id)
  },

  setPage: (activePage) => set({ activePage }),

  addProject: async (data) => {
    const now = new Date().toISOString()
    await db.projects.add({ ...data, workspaceId: get().activeWorkspaceId, progress: 0, createdAt: now, updatedAt: now })
    await get().load()
  },

  addTask: async (data) => {
    const now = new Date().toISOString()
    await db.tasks.add({ ...data, workspaceId: get().activeWorkspaceId, createdAt: now, updatedAt: now })
    await get().load()
  },

  updateTask: async (id, changes) => {
    await db.tasks.update(id, { ...changes, updatedAt: new Date().toISOString() })
    await get().load()
  },

  deleteTask: async (id) => {
    await db.tasks.delete(id)
    await db.tasks.where('parentId').equals(id).delete()
    await get().load()
  },

  addNote: async (data) => {
    const now = new Date().toISOString()
    await db.notes.add({ ...data, workspaceId: get().activeWorkspaceId, createdAt: now, updatedAt: now })
    await get().load()
  },

  addBug: async (data) => {
    await db.bugs.add({ ...data, workspaceId: get().activeWorkspaceId, createdAt: new Date().toISOString(), status: 'Open' })
    await get().load()
  },

  addTimeEntry: async (data) => {
    await db.timeEntries.add({ ...data, workspaceId: get().activeWorkspaceId, startAt: new Date().toISOString(), endAt: new Date().toISOString() })
    await get().load()
  },
}))
