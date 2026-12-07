let db
let activeWorkspaceId = null
let workspaces = []
let activeProjectId = null
let activePopupPage = 'Dashboard'

const openDatabase = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('DevFlow')
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const database = request.result
    if (database.objectStoreNames.contains('workspaces')) {
      resolve(database)
      return
    }

    const currentVersion = database.version
    database.close()
    const upgradeRequest = indexedDB.open('DevFlow', currentVersion + 1)
    upgradeRequest.onerror = () => reject(upgradeRequest.error)
    upgradeRequest.onupgradeneeded = () => {
      const upgraded = upgradeRequest.result
      if (!upgraded.objectStoreNames.contains('workspaces')) upgraded.createObjectStore('workspaces', { keyPath: 'id', autoIncrement: true })
      if (!upgraded.objectStoreNames.contains('projects')) upgraded.createObjectStore('projects', { keyPath: 'id', autoIncrement: true })
      if (!upgraded.objectStoreNames.contains('tasks')) upgraded.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true })
      if (!upgraded.objectStoreNames.contains('timeEntries')) upgraded.createObjectStore('timeEntries', { keyPath: 'id', autoIncrement: true })
    }
    upgradeRequest.onsuccess = () => resolve(upgradeRequest.result)
  }
})

const getAll = (storeName) => new Promise((resolve, reject) => {
  if (!db.objectStoreNames.contains(storeName)) {
    resolve([])
    return
  }
  const request = db.transaction(storeName, 'readonly').objectStore(storeName).getAll()
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

const addRecord = (storeName, record) => new Promise((resolve, reject) => {
  const request = db.transaction(storeName, 'readwrite').objectStore(storeName).add(record)
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

const updateRecord = (storeName, id, changes) => new Promise((resolve, reject) => {
  const transaction = db.transaction(storeName, 'readwrite')
  const store = transaction.objectStore(storeName)
  const request = store.get(id)
  request.onsuccess = () => {
    store.put({ ...request.result, ...changes, updatedAt: new Date().toISOString() })
  }
  transaction.oncomplete = () => resolve()
  transaction.onerror = () => reject(transaction.error)
})

const openFullPage = (page) => {
  if (page) chrome.storage.local.set({ devflow_initial_page: page })
  chrome.tabs.create({ url: chrome.runtime.getURL(`index.html${page ? `#${encodeURIComponent(page)}` : ''}`) })
  window.close()
}

async function refresh() {
  workspaces = await getAll('workspaces')
  if (!workspaces.length) {
    const now = new Date().toISOString()
    const personalId = await addRecord('workspaces', {
      name: 'Personal',
      icon: 'P',
      description: 'Personal development workspace',
      createdAt: now,
      updatedAt: now,
    })
    workspaces = await getAll('workspaces')
    activeWorkspaceId = personalId
  } else {
    const stored = await chrome.storage.local.get('devflow_active_workspace')
    activeWorkspaceId = workspaces.some(w => w.id === stored.devflow_active_workspace)
      ? stored.devflow_active_workspace
      : workspaces[0].id
  }

  await chrome.storage.local.set({ devflow_active_workspace: activeWorkspaceId })
  const select = document.getElementById('workspace-select')
  select.innerHTML = workspaces.map(w => `<option value="${w.id}" ${w.id === activeWorkspaceId ? 'selected' : ''}>${w.name}</option>`).join('')

  const [projects, tasks, timeEntries] = await Promise.all([
    getAll('projects'),
    getAll('tasks'),
    getAll('timeEntries'),
  ])

  const workspaceProjects = projects.filter(p => p.workspaceId == null || p.workspaceId === activeWorkspaceId)
  const workspaceTasks = tasks.filter(t => t.workspaceId == null || t.workspaceId === activeWorkspaceId)
  const completed = workspaceTasks.filter(t => t.status === 'Done').length
  const today = new Date().toISOString().slice(0, 10)
  const todaySeconds = timeEntries
    .filter(t => t.workspaceId == null || t.workspaceId === activeWorkspaceId)
    .filter(t => String(t.startAt || '').slice(0, 10) === today)
    .reduce((sum, t) => sum + Math.max(0, (new Date(t.endAt || t.startAt).getTime() - new Date(t.startAt).getTime()) / 3600000), 0)

  document.getElementById('project-count').textContent = workspaceProjects.length
  document.getElementById('task-count').textContent = workspaceTasks.length
  document.getElementById('done-count').textContent = completed
  document.getElementById('focus-count').textContent = `${todaySeconds.toFixed(1)}h`

  await chrome.storage.local.set({
    devflow_popup_overview: {
      workspace: workspaces.find(w => w.id === activeWorkspaceId)?.name || 'Personal',
      projects: workspaceProjects.length,
      tasks: workspaceTasks.length,
      completed,
    },
  })

  if (activeProjectId !== null) {
    const project = workspaceProjects.find(item => item.id === activeProjectId)
    if (project) {
      renderProjectDetail(project, workspaceTasks)
      return
    }
    activeProjectId = null
    switchPopupPage('Projects')
  }
  if (activePopupPage === 'All Tasks' || activePopupPage === 'My Day') {
    renderTaskRows(workspaceTasks)
  } else {
    renderTasks(workspaceTasks)
  }
  renderProjects(workspaceProjects)
}

function renderTasks(tasks) {
  const recentTasks = tasks.slice().reverse().slice(0, 8)
  renderTaskRows(recentTasks, 'No tasks in this workspace yet.')
}

function renderProjects(projects) {
  const list = document.getElementById('project-list')
  if (!projects.length) {
    list.innerHTML = '<div class="empty" style="grid-column:1/-1">No projects in this workspace yet.</div>'
    return
  }
  const visibleProjects = activePopupPage === 'Projects' ? projects : projects.slice(0, 6)
  list.innerHTML = visibleProjects.map(project => `
    <button class="project-card" data-project-id="${project.id}">
      <strong>${escapeHtml(project.name)}</strong><small>${escapeHtml(project.status || 'Idea')} · ${project.progress || 0}%</small>
    </button>
  `).join('')
}

function renderProjectDetail(project, tasks) {
  document.getElementById('page-title').textContent = project.name
  document.getElementById('overview').style.display = 'none'
  document.getElementById('quick-panel').style.display = 'none'
  document.getElementById('project-panel').style.display = 'none'
  document.querySelector('.bottom-actions').style.display = 'none'
  const taskPanel = document.getElementById('task-panel')
  taskPanel.style.display = ''
  document.getElementById('task-heading').textContent = `${project.name} tasks`
  document.getElementById('show-tasks').style.display = 'none'
  document.getElementById('add-project-task').style.display = ''
  document.getElementById('back-projects').style.display = ''
  document.getElementById('task-list').innerHTML = ''
  renderTaskRows(tasks.filter(task => task.projectId === project.id))
}

function renderTaskRows(tasks, emptyMessage = 'No tasks in this project yet.') {
  const list = document.getElementById('task-list')
  if (!tasks.length) {
    list.innerHTML = `<div class="empty">${escapeHtml(emptyMessage)}</div>`
    return
  }
  list.innerHTML = tasks.slice().reverse().map(task => `
    <div class="task-row">
      <button class="task-check ${task.status === 'Done' ? 'done' : ''}" data-task-id="${task.id}" title="Toggle complete">${task.status === 'Done' ? '✓' : ''}</button>
      <div class="task-title"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.status || 'Todo')} · ${escapeHtml(task.projectId ? 'Project task' : 'Personal task')}</small></div>
      <select class="task-status" data-status-task-id="${task.id}" aria-label="Task status">
        ${['Backlog', 'Todo', 'In Progress', 'In Review', 'Testing', 'Done', 'Blocked', 'Cancelled'].map(status => `<option ${status === (task.status || 'Todo') ? 'selected' : ''}>${status}</option>`).join('')}
      </select>
      <span class="priority">${escapeHtml(task.priority || 'Medium')}</span>
      <div class="task-actions"><button data-edit-task-id="${task.id}">Edit</button><button data-delete-task-id="${task.id}">Delete</button></div>
    </div>
  `).join('')
}

function escapeHtml(value) {
  const element = document.createElement('div')
  element.textContent = String(value ?? '')
  return element.innerHTML
}

document.getElementById('quick').addEventListener('submit', async (event) => {
  event.preventDefault()
  const title = document.getElementById('title').value.trim()
  if (!title) return
  await addRecord('tasks', {
    title,
    status: 'Todo',
    priority: document.getElementById('priority').value,
    workspaceId: activeWorkspaceId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })
  event.currentTarget.reset()
  await refresh()
})

document.getElementById('workspace-select').addEventListener('change', async (event) => {
  activeWorkspaceId = Number(event.target.value)
  await chrome.storage.local.set({ devflow_active_workspace: activeWorkspaceId })
  await refresh()
})

document.querySelectorAll('[data-page]').forEach(button => {
  button.addEventListener('click', () => switchPopupPage(button.dataset.page))
})

function switchPopupPage(page) {
  activeProjectId = null
  activePopupPage = page
  document.querySelectorAll('[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page)
  })
  document.getElementById('page-title').textContent =
    page === 'All Tasks' ? 'Tasks'
      : page === 'Developer Notes' ? 'Notes'
      : page === 'Bugs & Issues' ? 'Bugs & Issues'
      : page

  const quickPanel = document.getElementById('quick-panel')
  const taskPanel = document.getElementById('task-panel')
  const projectPanel = document.getElementById('project-panel')
  const bottomActions = document.querySelector('.bottom-actions')
  const overview = document.querySelector('.overview')
  document.getElementById('show-tasks').style.display = ''
  document.getElementById('add-project-task').style.display = 'none'
  document.getElementById('back-projects').style.display = 'none'

  if (page === 'Dashboard') {
    quickPanel.style.display = ''
    taskPanel.style.display = ''
    projectPanel.style.display = ''
    bottomActions.style.display = ''
    overview.style.display = ''
    document.getElementById('task-heading').textContent = 'Recent tasks'
    refresh()
  } else if (page === 'All Tasks' || page === 'My Day') {
    overview.style.display = 'none'
    quickPanel.style.display = ''
    taskPanel.style.display = ''
    projectPanel.style.display = 'none'
    bottomActions.style.display = 'none'
    document.getElementById('task-heading').textContent = page === 'My Day' ? 'My day tasks' : 'All tasks'
    refresh()
  } else if (page === 'Projects') {
    overview.style.display = 'none'
    quickPanel.style.display = 'none'
    taskPanel.style.display = 'none'
    projectPanel.style.display = ''
    bottomActions.style.display = 'none'
    refresh()
  } else {
    overview.style.display = 'none'
    quickPanel.style.display = 'none'
    taskPanel.style.display = ''
    projectPanel.style.display = 'none'
    bottomActions.style.display = 'none'
    document.getElementById('task-heading').textContent = 'Recent tasks'
    document.getElementById('task-list').innerHTML =
      `<div class="empty">${escapeHtml(page)} is available in the full workspace.<br><br><button class="secondary" id="open-feature">Open full page</button></div>`
    document.getElementById('open-feature').addEventListener('click', () => openFullPage(page))
  }
}

document.getElementById('collapse-menu').addEventListener('click', () => {
  const shell = document.querySelector('.popup-shell')
  const collapsed = shell.classList.toggle('collapsed')
  document.getElementById('collapse-menu').textContent = collapsed ? '›' : '‹'
  document.getElementById('collapse-menu').title = collapsed ? 'Expand menu' : 'Collapse menu'
})

document.getElementById('open').addEventListener('click', () => openFullPage())
document.getElementById('side').addEventListener('click', async () => {
  const currentWindow = await chrome.windows.getCurrent()
  await chrome.sidePanel.open({ windowId: currentWindow.id })
  window.close()
})
document.getElementById('show-tasks').addEventListener('click', () => switchPopupPage('All Tasks'))
document.getElementById('show-projects').addEventListener('click', () => switchPopupPage('Projects'))
document.getElementById('project-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-project-id]')
  if (!button) return
  activeProjectId = Number(button.dataset.projectId)
  await refresh()
})
document.getElementById('back-projects').addEventListener('click', () => switchPopupPage('Projects'))
document.getElementById('add-project-task').addEventListener('click', async () => {
  const title = window.prompt('Task title')
  if (!title || !title.trim() || activeProjectId === null) return
  await addRecord('tasks', {
    title: title.trim(),
    status: 'Todo',
    priority: 'Medium',
    projectId: activeProjectId,
    workspaceId: activeWorkspaceId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })
  await refresh()
})
document.getElementById('task-list').addEventListener('click', async (event) => {
  const editButton = event.target.closest('[data-edit-task-id]')
  const deleteButton = event.target.closest('[data-delete-task-id]')
  if (editButton) {
    const id = Number(editButton.dataset.editTaskId)
    const tasks = await getAll('tasks')
    const task = tasks.find(item => item.id === id)
    if (!task) return
    const title = window.prompt('Edit task title', task.title)
    if (title && title.trim()) {
      await updateRecord('tasks', id, { title: title.trim() })
      await refresh()
    }
    return
  }
  if (deleteButton) {
    const id = Number(deleteButton.dataset.deleteTaskId)
    if (!window.confirm('Delete this task?')) return
    const transaction = db.transaction(['tasks'], 'readwrite')
    transaction.objectStore('tasks').delete(id)
    transaction.oncomplete = () => refresh()
    transaction.onerror = () => console.error('Could not delete task:', transaction.error)
    return
  }
  const checkButton = event.target.closest('[data-task-id]')
  if (checkButton) {
    const id = Number(checkButton.dataset.taskId)
    const tasks = await getAll('tasks')
    const task = tasks.find(item => item.id === id)
    if (task) {
      await updateRecord('tasks', id, { status: task.status === 'Done' ? 'Todo' : 'Done' })
      await refresh()
    }
  }
})
document.getElementById('task-list').addEventListener('change', async (event) => {
  const select = event.target.closest('[data-status-task-id]')
  if (!select) return
  await updateRecord('tasks', Number(select.dataset.statusTaskId), { status: select.value })
  await refresh()
})
document.getElementById('add-project').addEventListener('click', async () => {
  const name = window.prompt('Project name')
  if (!name || !name.trim()) return
  await addRecord('projects', {
    name: name.trim(),
    description: '',
    status: 'Planning',
    category: 'Personal',
    priority: 'Medium',
    workspaceId: activeWorkspaceId,
    progress: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })
  await refresh()
})

openDatabase().then(database => {
  db = database
  return refresh()
}).catch(error => {
  document.querySelector('.content').innerHTML = `<div class="empty">Could not open DevFlow data: ${escapeHtml(error.message)}</div>`
})
