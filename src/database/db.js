import Dexie from 'dexie'

export const db = new Dexie('DevFlow')

db.version(1).stores({
  projects: '++id,name,status,category,priority,createdAt,updatedAt',
  tasks: '++id,title,status,priority,projectId,parentId,dueDate,createdAt,updatedAt',
  subtasks: '++id,title,status,parentId,createdAt',
  milestones: '++id,title,projectId,dueDate,status',
  bugs: '++id,title,status,priority,projectId,createdAt',
  notes: '++id,title,projectId,updatedAt',
  repositories: '++id,name,projectId,url',
  timeEntries: '++id,taskId,projectId,startAt,endAt',
  focusSessions: '++id,startAt,endAt,duration',
  dailyGoals: '++id,date,completed',
  activityLogs: '++id,type,createdAt',
  settings: '&key,value',
  backups: '++id,createdAt',
})

db.version(2).stores({
  workspaces: '++id,name,icon,description,createdAt,updatedAt',
  projects: '++id,name,status,category,priority,workspaceId,createdAt,updatedAt',
  tasks: '++id,title,status,priority,projectId,parentId,workspaceId,dueDate,createdAt,updatedAt',
  notes: '++id,title,projectId,workspaceId,updatedAt',
  bugs: '++id,title,status,priority,projectId,workspaceId,createdAt',
  timeEntries: '++id,taskId,projectId,workspaceId,startAt,endAt',
})
