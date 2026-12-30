import type { ServiceKind } from '@devflow/core/databases/client'
import type { UiPart } from '@devflow/kit/registry/parts'

const pages = () => import('./Databases')
const add = (kind: ServiceKind) => () => import('./ServerForm').then(m => m.openServerForm({ open: true, kind }))

export const dataUi: UiPart = {
  pages: { databases: () => pages().then(m => m.Databases), caches: () => pages().then(m => m.Caches), storage: () => pages().then(m => m.ObjectStorage) },
  commands: { 'new.database': add('databases'), 'new.cache': add('caches'), 'new.storage': add('storage') },
  windows: {
    'db-server': () => import('./ServerForm'),
  },
  projectData: [{ module: 'data', value: 'connections', label: 'Connections', load: () => import('./ProjectData').then(m => m.ProjectConnections), open: () => import('./ProjectData').then(m => m.ProjectServer) }],
}
