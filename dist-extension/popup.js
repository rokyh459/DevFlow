let db
let activeWorkspaceId = null
let workspaces = []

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

  renderTasks(workspaceTasks)
  renderProjects(workspaceProjects)
}

function renderTasks(tasks) {
  const list = document.getElementById('task-list')
  if (!tasks.length) {
    list.innerHTML = '<div class="empty">No tasks in this workspace yet.</div>'
    return
  }
  list.innerHTML = tasks.slice().reverse().slice(0, 8).map(task => `
    <div class="task-row">
      <button class="task-check ${task.status === 'Done' ? 'done' : ''}" data-task-id="${task.id}" title="Toggle complete">${task.status === 'Done' ? '✓' : ''}</button>
      <div class="task-title"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(task.status || 'Todo')} · ${escapeHtml(task.projectId ? 'Project task' : 'Personal task')}</small></div>
      <span class="priority">${escapeHtml(task.priority || 'Medium')}</span>
    </div>
  `).join('')
}

function renderProjects(projects) {
  const list = document.getElementById('project-list')
  if (!projects.length) {
    list.innerHTML = '<div class="empty" style="grid-column:1/-1">No projects in this workspace yet.</div>'
    return
  }
  list.innerHTML = projects.slice(0, 6).map(project => `
    <div class="project-card"><strong>${escapeHtml(project.name)}</strong><small>${escapeHtml(project.status || 'Idea')} · ${project.progress || 0}%</small></div>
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

document.getElementById('task-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-task-id]')
  if (!button) return
  const id = Number(button.dataset.taskId)
  const tasks = await getAll('tasks')
  const task = tasks.find(item => item.id === id)
  if (task) {
    await updateRecord('tasks', id, { status: task.status === 'Done' ? 'Todo' : 'Done' })
    await refresh()
  }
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
  document.querySelectorAll('[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page)
  })
  document.getElementById('page-title').textContent =
    page === 'All Tasks' ? 'Tasks'
      : page === 'Developer Notes' ? 'Notes'
      : page === 'Bugs & Issues' ? 'Bugs & Issues'
      : page

  const quickPanel = document.getElementById('quick').closest('.panel')
  const taskPanel = document.getElementById('task-list').closest('.panel')
  const projectPanel = document.getElementById('project-list').closest('.panel')
  const bottomActions = document.querySelector('.bottom-actions')
  const overview = document.querySelector('.overview')

  if (page === 'Dashboard') {
    quickPanel.style.display = ''
    taskPanel.style.display = ''
    projectPanel.style.display = ''
    bottomActions.style.display = ''
    overview.style.display = ''
  } else if (page === 'All Tasks' || page === 'My Day') {
    overview.style.display = 'none'
    quickPanel.style.display = ''
    taskPanel.style.display = ''
    projectPanel.style.display = 'none'
    bottomActions.style.display = 'none'
  } else if (page === 'Projects') {
    overview.style.display = 'none'
    quickPanel.style.display = 'none'
    taskPanel.style.display = 'none'
    projectPanel.style.display = ''
    bottomActions.style.display = 'none'
  } else {
    overview.style.display = 'none'
    quickPanel.style.display = 'none'
    taskPanel.style.display = ''
    projectPanel.style.display = 'none'
    bottomActions.style.display = 'none'
    document.getElementById('task-list').innerHTML =
      `<div class="empty">${escapeHtml(page)} is available in the full workspace.<br><br><button class="secondary" id="open-feature">Open ${escapeHtml(page)}</button></div>`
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
document.getElementById('show-tasks').addEventListener('click', () => openFullPage('All Tasks'))
document.getElementById('show-projects').addEventListener('click', () => openFullPage('Projects'))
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
