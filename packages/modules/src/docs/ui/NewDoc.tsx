import React from 'react'
import { FileText } from 'lucide-react'
import { starter, TEMPLATES } from '@devflow/core/docs/templates'
import { DOC_TEMPLATE, type Doc, type Project } from '@devflow/core/model/schemas'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { act, placeHref } from '@devflow/kit/data/hooks'
import { projectField } from '@devflow/kit/forms/options'
import { navigate } from '@devflow/kit/routing/router'
import { TEMPLATE_ICON } from './TemplatePicker'

/** `at`: the project it is made in, unless they choose another. */
export const newDoc = (projects: Project[], at?: string) => openForm({
  title: 'New doc', icon: <FileText size={16} />, submitLabel: 'Create and write',
  fields: [
    { key: 'title', label: 'Title', required: true }, ...projectField(projects, true, at),
    { key: 'template', label: 'Template', type: 'select', required: true, half: true, initial: 'blank', options: DOC_TEMPLATE.map(t => ({ value: t, label: TEMPLATES[t].label, description: TEMPLATES[t].use, icon: React.createElement(TEMPLATE_ICON[t], { size: 14 }) })) },
  ],
  onSubmit: async v => {
    const template = v.template as Doc['template']
    const doc = await act('doc.create', { title: v.title, projectId: v.projectId === 'unsorted' ? null : v.projectId, template, format: 'md', body: starter(template) }, { quiet: true })
    if (!doc) return 'It wasn’t saved.'
    navigate(placeHref(doc.projectId, 'docs', doc.id), { edit: '1' })
  },
})
