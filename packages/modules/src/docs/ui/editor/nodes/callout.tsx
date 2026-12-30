import { Info, Lightbulb, MessageSquareWarning, OctagonAlert, TriangleAlert } from 'lucide-react'
import { Pick } from '@devflow/kit/editor/Pick'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { CALLOUTS, type CalloutKind } from '@devflow/kit/editor/convert'

export const CALLOUT_LOOK: Record<CalloutKind, { cls: string; label: string; icon: string; hint: string }> = {
  NOTE: { cls: 'info', label: 'Note', icon: 'ℹ', hint: 'Worth knowing' },
  TIP: { cls: 'success', label: 'Tip', icon: '✓', hint: 'A better way, or the answer' },
  IMPORTANT: { cls: 'important', label: 'Important', icon: '!', hint: 'Needed to get it right' },
  WARNING: { cls: 'warning', label: 'Warning', icon: '⚠', hint: 'Can go wrong if missed' },
  CAUTION: { cls: 'danger', label: 'Caution', icon: '⛔', hint: 'Can’t be undone, or unsafe' },
}

const CALLOUT_ICON: Record<CalloutKind, typeof Info> = { NOTE: Info, TIP: Lightbulb, IMPORTANT: MessageSquareWarning, WARNING: TriangleAlert, CAUTION: OctagonAlert }
/** A callout's kind as a small icon in its own colour. */
function CalloutIcon({ kind }: { kind: CalloutKind }) {
  const Icon = CALLOUT_ICON[kind]
  return <Icon size={14} className={`ed-callout-icon tone-${CALLOUT_LOOK[kind].cls}`} aria-hidden />
}

/* ─────────── Callout ─────────── */

function CalloutView({ node, updateAttributes }: ReactNodeViewProps) {
  const kind = (node.attrs.kind as CalloutKind) ?? 'NOTE', look = CALLOUT_LOOK[kind] ?? CALLOUT_LOOK.NOTE
  return (
    <NodeViewWrapper className={`callout callout-${look.cls} ed-callout`}>
      <Pick className="ed-callout-kind" label="Kind of callout" value={kind} onChange={k => updateAttributes({ kind: k })}
        options={CALLOUTS.map(k => ({ value: k, label: CALLOUT_LOOK[k].label, hint: CALLOUT_LOOK[k].hint, icon: <CalloutIcon kind={k} /> }))}><CalloutIcon kind={kind} /></Pick>
      <NodeViewContent className="ed-callout-body" />
    </NodeViewWrapper>
  )
}

export const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ kind: { default: 'NOTE', parseHTML: el => el.getAttribute('data-callout') ?? 'NOTE' } }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': node.attrs.kind, class: `callout callout-${CALLOUT_LOOK[node.attrs.kind as CalloutKind]?.cls ?? 'info'}` }), 0],
  addNodeView: () => ReactNodeViewRenderer(CalloutView),
})
