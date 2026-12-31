import { useContext, useMemo } from 'react'
import { Pick } from '@devflow/kit/editor/Pick'
import { LiveContext } from '@devflow/kit/editor/context'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { roadmapHtml, taskTableHtml } from '@devflow/core/docs/render'

/* ─────────── Live roadmap and task table ─────────── */

function LiveView({ node, updateAttributes, selected }: ReactNodeViewProps) {
  const live = useContext(LiveContext)
  const tasks = node.attrs.name === 'tasks'
  const html = useMemo(() => (!live ? '' : tasks ? taskTableHtml(live, { show: node.attrs.show, milestone: node.attrs.milestone }) : roadmapHtml(live)), [live, tasks, node.attrs.show, node.attrs.milestone])
  const milestones = live?.plan.flatMap(p => p.milestones.map(m => m.milestone)) ?? []
  return (
    <NodeViewWrapper className="ed-live" data-selected={selected || undefined}>
      <div className="ed-live-bar" contentEditable={false}>
        <span className="ed-live-name">{tasks ? 'Tasks' : 'Roadmap'}<em>live from the project</em></span>
        {tasks && <>
          <Pick label="Which tasks" value={node.attrs.show === 'all' ? 'all' : 'open'} onChange={v => updateAttributes({ show: v === 'all' ? 'all' : '' })}
            options={[{ value: 'open', label: 'Open tasks', hint: 'What is still to do' }, { value: 'all', label: 'All tasks', hint: 'Finished ones too' }]} />
          {milestones.length > 0 && <Pick label="Milestone" value={node.attrs.milestone || 'any'} onChange={v => updateAttributes({ milestone: v === 'any' ? '' : v })}
            options={[{ value: 'any', label: 'Every milestone' }, ...milestones.map(m => ({ value: m.id, label: m.title }))]} />}
        </>}
      </div>
      <div className="live" contentEditable={false} dangerouslySetInnerHTML={{ __html: live?.project ? html : '<p class="empty">Shown once the doc is in a project.</p>' }} />
    </NodeViewWrapper>
  )
}
export const LiveBlock = Node.create({
  name: 'liveBlock', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ name: { default: 'roadmap' }, show: { default: '' }, milestone: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-live]', getAttrs: el => ({ name: (el as HTMLElement).getAttribute('data-live') }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-live': node.attrs.name })],
  addNodeView: () => ReactNodeViewRenderer(LiveView),
})
