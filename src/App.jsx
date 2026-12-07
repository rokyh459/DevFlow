import React, { useEffect, useMemo, useState } from 'react'
import {
  LayoutDashboard, Sun, Inbox, ListTodo, FolderKanban, CalendarDays,
  Columns3, Route, Milestone, Bug, GitBranch, StickyNote, BookOpen,
  Code2, Timer, Target, BarChart3, FileText, Bell, Archive, Trash2,
  Settings, Search, Plus, ChevronDown, Check, Circle, Clock3,
  ArrowUpRight, MoreHorizontal, X, Download, Upload, Moon,
} from 'lucide-react'
import { useDevFlowStore } from './stores/useDevFlowStore'
import { db } from './database/db'
import logo from './image/logo.png'

const NAV = [
  { label: 'WORKSPACE', items: [
    ['Dashboard', LayoutDashboard], ['My Day', Sun], ['Inbox', Inbox],
    ['All Tasks', ListTodo], ['Projects', FolderKanban], ['Calendar', CalendarDays],
    ['Kanban Board', Columns3],
  ]},
  { label: 'DEVELOPMENT', items: [
    ['Roadmap', Route], ['Milestones', Milestone], ['Bugs & Issues', Bug],
    ['Git Repositories', GitBranch], ['Git Activity', GitBranch],
    ['Developer Notes', StickyNote], ['Documentation', BookOpen], ['Code Snippets', Code2],
  ]},
  { label: 'PRODUCTIVITY', items: [
    ['Time Tracking', Timer], ['Focus Timer', Target], ['Daily Goals', Target],
    ['Analytics', BarChart3], ['Reports', FileText],
  ]},
  { label: 'SYSTEM', items: [
    ['Notifications', Bell], ['Archive', Archive], ['Trash', Trash2], ['Settings', Settings],
  ]},
]

function Modal({ title, fields, onClose, onSubmit }) {
  const [values, setValues] = useState({})
  const submit = (event) => {
    event.preventEvent?.()
    event.preventDefault()
    if (!values.name && !values.title) return
    onSubmit(values)
  }
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose}><X size={18}/></button>
        </div>
        <div className="modal-fields">
          {fields.map((field) => (
            <label key={field.key}>
              <span>{field.label}</span>
              {field.type === 'textarea'
                ? <textarea rows="4" required={field.required} value={values[field.key] || ''} onChange={(e) => setValues({...values, [field.key]: e.target.value})}/>
                : field.options
                  ? <select required={field.required} value={values[field.key] || ''} onChange={(e) => setValues({...values, [field.key]: e.target.value})}>
                      <option value="">Select...</option>{field.options.map(v => <option key={v}>{v}</option>)}
                    </select>
                  : <input type={field.type || 'text'} required={field.required} value={values[field.key] || ''} onChange={(e) => setValues({...values, [field.key]: e.target.value})}/>}
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="button primary">Create</button>
        </div>
      </form>
    </div>
  )
}

function Sidebar({ active, setActive, workspaces, activeWorkspaceId, switchWorkspace, onAddWorkspace }) {
  return (
    <aside className="sidebar">
      <div className="brand"><img className="brand-logo" src={logo} alt="DevFlow logo"/><span>DevFlow</span></div>
      <div className="workspace-switcher">
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace-row">
          <select
            value={activeWorkspaceId || ''}
            onChange={(event) => switchWorkspace(Number(event.target.value))}
            aria-label="Active workspace"
          >
            {workspaces.map(workspace => (
              <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
            ))}
          </select>
          <button className="icon-button" type="button" onClick={onAddWorkspace} title="Create workspace"><Plus size={14}/></button>
        </div>
      </div>
      <nav>
        {NAV.map(section => (
          <div className="nav-section" key={section.label}>
            <div className="nav-label">{section.label}</div>
            {section.items.map(([name, Icon]) => (
              <button className={`nav-item ${active === name ? 'active' : ''}`} key={name} onClick={() => setActive(name)}>
                <Icon size={16}/><span>{name}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="profile">
        <div className="avatar">JD</div>
        <div><strong>Developer</strong><small>Personal workspace</small></div>
        <MoreHorizontal size={16}/>
      </div>
    </aside>
  )
}

function Header({ title, onAdd }) {
  const [dark, setDark] = useState(false)
  const toggle = () => {
    setDark(!dark)
    document.documentElement.classList.toggle('dark', !dark)
  }
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="topbar-actions">
        <button className="search"><Search size={16}/><span>Search workspace</span><kbd>⌘ K</kbd></button>
        <button className="icon-button" onClick={toggle}>{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>
        {onAdd && <button className="button primary" onClick={onAdd}><Plus size={16}/> Create</button>}
      </div>
    </header>
  )
}

function MetricCard({ label, value, detail, icon: Icon, tone }) {
  return (
    <div className="metric-card">
      <div className={`metric-icon ${tone}`}><Icon size={17}/></div>
      <div className="metric-main"><span>{label}</span><strong>{value}</strong></div>
      {detail && <small>{detail}</small>}
    </div>
  )
}

function Dashboard({ onNavigate }) {
  const { projects, tasks } = useDevFlowStore()
  const done = tasks.filter(t => t.status === 'Done').length
  const active = projects.filter(p => p.status === 'Active').length
  const today = new Date().toISOString().slice(0, 10)
  const todayTasks = tasks.filter(t => t.dueDate === today).length
  const overdue = tasks.filter(t => t.dueDate && t.dueDate < today && t.status !== 'Done').length

  return (
    <div className="page">
      <div className="dashboard-intro">
        <div><p className="eyebrow">MONDAY, DECEMBER 7</p><h2>Good morning, Developer</h2></div>
        <div className="quick-actions">
          <button onClick={() => onNavigate('All Tasks')}><Plus size={15}/> Quick task</button>
          <button onClick={() => onNavigate('Projects')}><Plus size={15}/> New project</button>
        </div>
      </div>
      <div className="metrics-grid">
        <MetricCard label="Total projects" value={projects.length} detail={`${active} active`} icon={FolderKanban} tone="blue"/>
        <MetricCard label="Tasks completed" value={done} detail={`${tasks.length} total tasks`} icon={Check} tone="green"/>
        <MetricCard label="In progress" value={tasks.filter(t => t.status === 'In Progress').length} detail="Keep the momentum" icon={Clock3} tone="violet"/>
        <MetricCard label="Overdue" value={overdue} detail={overdue ? 'Needs attention' : 'Everything is on track'} icon={Bell} tone="orange"/>
      </div>
      <div className="dashboard-grid">
        <section className="panel wide">
          <div className="panel-head"><div><h3>My tasks</h3><p>{todayTasks} due today</p></div><button onClick={() => onNavigate('All Tasks')}>View all <ArrowUpRight size={14}/></button></div>
          {tasks.length === 0 ? (
            <EmptyState title="No tasks yet" text="Create your first task to start planning."/>
          ) : (
            <div className="task-list">{tasks.slice(0, 6).map(task => (
              <div className="task-row" key={task.id}>
                <button className={`task-check ${task.status === 'Done' ? 'checked' : ''}`}>{task.status === 'Done' && <Check size={12}/>}</button>
                <div><strong>{task.title}</strong><small>{task.projectId ? 'Project task' : 'Personal task'} · {task.status}</small></div>
                {task.priority && <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>}
              </div>
            ))}</div>
          )}
        </section>
        <section className="panel">
          <div className="panel-head"><div><h3>Projects</h3><p>Active progress</p></div></div>
          {projects.length === 0 ? <EmptyState title="No projects" text="Add a project to organize work."/> :
            <div className="project-list">{projects.slice(0, 5).map(project => (
              <div className="project-row" key={project.id}>
                <div className="project-icon">{project.name?.slice(0, 1).toUpperCase()}</div>
                <div><strong>{project.name}</strong><div className="progress"><span style={{width: `${project.progress || 0}%`}}/></div></div>
                <small>{project.progress || 0}%</small>
              </div>
            ))}</div>}
        </section>
        <section className="panel">
          <div className="panel-head"><div><h3>Daily goals</h3><p>Today</p></div></div>
          <div className="goal-ring"><div><strong>{Math.min(100, tasks.length ? Math.round(done/tasks.length*100) : 0)}%</strong><span>completed</span></div></div>
          <div className="goal-lines"><span><Circle size={12}/> Complete 3 priority tasks</span><span><Circle size={12}/> 90 minutes of focused work</span></div>
        </section>
      </div>
    </div>
  )
}

function EmptyState({ title, text }) {
  return <div className="empty-state"><div className="empty-icon"><Inbox size={20}/></div><strong>{title}</strong><span>{text}</span></div>
}

function Projects({ onAdd }) {
  const { projects } = useDevFlowStore()
  const [filter, setFilter] = useState('All')
  const visible = filter === 'All' ? projects : projects.filter(p => p.status === filter)
  return (
    <div className="page">
      <div className="page-toolbar"><div className="tabs"><button className={filter === 'All' ? 'active' : ''} onClick={() => setFilter('All')}>All <span>{projects.length}</span></button>{['Active','Planning','Completed'].map(v => <button key={v} className={filter === v ? 'active' : ''} onClick={() => setFilter(v)}>{v}</button>)}</div><button className="button primary" onClick={onAdd}><Plus size={16}/> New project</button></div>
      {visible.length === 0 ? <section className="panel large-empty"><EmptyState title="No projects found" text="Create a project to organize your development work."/></section> :
        <div className="project-grid">{visible.map(project => (
          <article className="project-card" key={project.id}>
            <div className="project-card-head"><div className="project-icon large">{project.name?.slice(0, 1).toUpperCase()}</div><button className="icon-button"><MoreHorizontal size={16}/></button></div>
            <h3>{project.name}</h3><p>{project.description || 'No description yet.'}</p>
            <div className="project-meta"><span className={`status-dot ${project.status?.toLowerCase().replace(' ','-')}`}>{project.status}</span><span>{project.category}</span></div>
            <div className="card-progress"><div className="progress"><span style={{width: `${project.progress || 0}%`}}/></div><small>{project.progress || 0}%</small></div>
          </article>
        ))}</div>}
    </div>
  )
}

function Tasks({ onAdd }) {
  const { tasks, updateTask, deleteTask } = useDevFlowStore()
  const [query, setQuery] = useState('')
  const visible = tasks.filter(t => t.title?.toLowerCase().includes(query.toLowerCase()))
  const toggle = (task) => updateTask(task.id, { status: task.status === 'Done' ? 'Todo' : 'Done' })
  return (
    <div className="page">
      <div className="page-toolbar"><div className="inline-search"><Search size={15}/><input placeholder="Search tasks..." value={query} onChange={(e) => setQuery(e.target.value)}/></div><button className="button primary" onClick={onAdd}><Plus size={16}/> New task</button></div>
      <section className="panel table-panel">
        <div className="table-head"><span>Task</span><span>Status</span><span>Priority</span><span>Due date</span><span/></div>
        {visible.length === 0 ? <EmptyState title="No tasks" text="Create an independent or project task."/> : visible.map(task => (
          <div className="table-row" key={task.id}>
            <button className="task-title" onClick={() => toggle(task)}><span className={`task-check ${task.status === 'Done' ? 'checked' : ''}`}>{task.status === 'Done' && <Check size={12}/>}</span><strong>{task.title}</strong></button>
            <span className="status-pill">{task.status || 'Todo'}</span>
            <span className={`priority ${task.priority?.toLowerCase() || 'medium'}`}>{task.priority || 'Medium'}</span>
            <span>{task.dueDate ? new Date(task.dueDate+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'}) : '—'}</span>
            <button className="icon-button" onClick={() => { if(confirm('Delete this task?')) deleteTask(task.id) }}><Trash2 size={15}/></button>
          </div>
        ))}
      </section>
    </div>
  )
}

function Kanban() {
  const { tasks, updateTask } = useDevFlowStore()
  const columns = ['Backlog','Todo','In Progress','In Review','Done']
  return (
    <div className="page kanban-page">
      <div className="kanban">
        {columns.map(column => (
          <section className="kanban-column" key={column}>
            <div className="kanban-head"><div><span className="column-dot"/><strong>{column}</strong><small>{tasks.filter(t => (t.status || 'Todo') === column).length}</small></div><button className="icon-button"><Plus size={15}/></button></div>
            {tasks.filter(t => (t.status || 'Todo') === column).map(task => (
              <article className="kanban-card" key={task.id}>
                <div className="kanban-card-top"><span className={`priority ${task.priority?.toLowerCase() || 'medium'}`}>{task.priority || 'Medium'}</span><button className="icon-button"><MoreHorizontal size={14}/></button></div>
                <h4>{task.title}</h4>
                {task.description && <p>{task.description}</p>}
                <div className="kanban-card-foot"><span><CalendarDays size={13}/>{task.dueDate ? task.dueDate.slice(5) : 'No date'}</span>
                  <select value={task.status || 'Todo'} onChange={e => updateTask(task.id,{status:e.target.value})}><option>Backlog</option><option>Todo</option><option>In Progress</option><option>In Review</option><option>Done</option></select>
                </div>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}

function GenericFeature({ title, emptyText, onAdd }) {
  return (
    <div className="page"><section className="panel large-empty"><div className="feature-heading"><div><h3>{title}</h3><p>Organize and review your {title.toLowerCase()}.</p></div>{onAdd && <button className="button primary" onClick={onAdd}><Plus size={16}/> Add</button>}</div><EmptyState title={`No ${title.toLowerCase()} yet`} text={emptyText}/></section></div>
  )
}

function Notes() {
  const { notes, addNote } = useDevFlowStore()
  const [open, setOpen] = useState(false)
  return (
    <div className="page">
      <div className="page-toolbar"><div/><button className="button primary" onClick={() => setOpen(true)}><Plus size={16}/> New note</button></div>
      {notes.length === 0 ? <section className="panel large-empty"><EmptyState title="No notes yet" text="Capture ideas, decisions and developer notes."/></section> :
        <div className="notes-grid">{notes.map(note => <article className="note-card" key={note.id}><h3>{note.title}</h3><p>{note.content}</p></article>)}</div>}
      {open && <Modal title="Create note" fields={[{key:'title',label:'Title',required:true},{key:'content',label:'Content',type:'textarea',required:true}]} onClose={() => setOpen(false)} onSubmit={async v => {await addNote(v);setOpen(false)}}/>}
    </div>
  )
}

function SettingsView() {
  const [theme, setTheme] = useState('Light')
  const exportData = async () => {
    const snapshot = {}
    for (const table of db.tables) snapshot[table.name] = await table.toArray()
    const blob = new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'})
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href=url; a.download=`devflow-backup-${new Date().toISOString().slice(0,10)}.json`; a.click(); URL.revokeObjectURL(url)
  }
  const importData = async (event) => {
    const file = event.target.files?.[0]; if(!file) return
    try {
      const data = JSON.parse(await file.text())
      for (const [name, rows] of Object.entries(data)) {
        if (db.table(name)) { await db.table(name).clear(); if(rows.length) await db.table(name).bulkAdd(rows) }
      }
      window.location.reload()
    } catch { alert('Invalid DevFlow backup file.') }
  }
  return (
    <div className="page settings-page">
      <section className="panel settings-panel"><h3>Appearance</h3><div className="setting-row"><div><strong>Theme</strong><p>Choose how DevFlow looks.</p></div><div className="theme-options">{['Light','Dark','System'].map(v => <button key={v} className={theme===v?'active':''} onClick={()=>{setTheme(v);document.documentElement.classList.toggle('dark',v==='Dark')}}>{v}</button>)}</div></div></section>
      <section className="panel settings-panel"><h3>Local data</h3><div className="setting-row"><div><strong>Backup & restore</strong><p>Export or import all local workspace data.</p></div><div className="backup-actions"><button className="button secondary" onClick={exportData}><Download size={16}/> Export</button><label className="button secondary"><Upload size={16}/> Import<input type="file" accept="application/json" onChange={importData}/></label></div></div></section>
    </div>
  )
}

export default function App() {
  const store = useDevFlowStore()
  const [modal, setModal] = useState(null)
  useEffect(() => {
    const applyHashPage = () => {
      const page = decodeURIComponent(location.hash.replace(/^#/, ''))
      if (page) store.setPage(page)
    }
    applyHashPage()
    window.addEventListener('hashchange', applyHashPage)
    return () => window.removeEventListener('hashchange', applyHashPage)
  }, [])
  useEffect(() => {
    const initialize = async () => {
      await store.load()
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get('devflow_quick_capture', async (result) => {
          if (result.devflow_quick_capture) {
            await store.addTask({
              title: result.devflow_quick_capture,
              status: 'Todo',
              priority: 'Medium',
            })
            chrome.storage.local.remove('devflow_quick_capture')
          }
        })
      }
    }
    initialize()
  }, [])

  const projectModal = { type:'project', title:'Create project', fields:[
    {key:'name',label:'Project name',required:true},{key:'description',label:'Description',type:'textarea'},
    {key:'status',label:'Status',options:['Idea','Planning','Active','On Hold','Completed','Archived'],required:true},
    {key:'category',label:'Category',options:['Personal','Learning','Open Source','Experimental','Business'],required:true},
    {key:'priority',label:'Priority',options:['Low','Medium','High','Urgent','Critical']},
  ]}
  const taskModal = { type:'task', title:'Create task', fields:[
    {key:'title',label:'Task title',required:true},{key:'description',label:'Description',type:'textarea'},
    {key:'status',label:'Status',options:['Backlog','Todo','In Progress','In Review','Testing','Blocked','Done','Cancelled'],required:true},
    {key:'priority',label:'Priority',options:['Low','Medium','High','Urgent','Critical'],required:true},
    {key:'dueDate',label:'Due date',type:'date'},
  ]}

  let content
  if (store.activePage === 'Dashboard') content = <Dashboard onNavigate={store.setPage}/>
  else if (store.activePage === 'Projects') content = <Projects onAdd={() => setModal(projectModal)}/>
  else if (store.activePage === 'All Tasks' || store.activePage === 'My Day' || store.activePage === 'Inbox') content = <Tasks onAdd={() => setModal(taskModal)}/>
  else if (store.activePage === 'Kanban Board') content = <Kanban/>
  else if (store.activePage === 'Developer Notes' || store.activePage === 'Documentation') content = <Notes/>
  else if (store.activePage === 'Settings') content = <SettingsView/>
  else content = <GenericFeature title={store.activePage} emptyText={`Start by adding a ${store.activePage.toLowerCase()} item.`}/>

  const submitModal = async (values) => {
    if (modal?.type === 'project') await store.addProject(values)
    else if (modal?.type === 'workspace') await store.addWorkspace(values)
    else await store.addTask(values)
    setModal(null)
  }
  const hasCreate = ['Projects','All Tasks','My Day','Inbox','Kanban Board'].includes(store.activePage)
  const onAdd = store.activePage === 'Projects' ? () => setModal(projectModal) : () => setModal(taskModal)

  return (
    <div className="app-shell">
      <Sidebar
        active={store.activePage}
        setActive={store.setPage}
        workspaces={store.workspaces}
        activeWorkspaceId={store.activeWorkspaceId}
        switchWorkspace={store.switchWorkspace}
        onAddWorkspace={() => setModal({
          type: 'workspace',
          title: 'Create workspace',
          fields: [
            { key: 'name', label: 'Workspace name', required: true },
            { key: 'description', label: 'Description', type: 'textarea' },
          ],
        })}
      />
      <main className="main"><Header title={store.activePage} onAdd={hasCreate ? onAdd : null}/>{content}</main>
      {modal && <Modal {...modal} onClose={() => setModal(null)} onSubmit={submitModal}/>}
    </div>
  )
}
