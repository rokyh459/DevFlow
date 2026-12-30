import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { TitleInput } from './steps'

/* ─────────── Cards ─────────── */

function CardsView({ editor, getPos, node }: ReactNodeViewProps) {
  const add = () => {
    const at = (getPos() ?? 0) + node.nodeSize - 1
    editor.chain().insertContentAt(at, { type: 'card', attrs: { title: 'New card', href: '' }, content: [{ type: 'paragraph' }] }).focus(at + 2).run()
  }
  return (
    <NodeViewWrapper className="ed-cards-wrap">
      <NodeViewContent className="cards ed-cards" />
      <button type="button" contentEditable={false} className="ed-add" onClick={add}>+ Add a card</button>
    </NodeViewWrapper>
  )
}
function CardView({ node, updateAttributes }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper className="card ed-card">
      <TitleInput className="ed-title-input card-title" value={node.attrs.title} placeholder="Card title" onChange={title => updateAttributes({ title })} />
      <NodeViewContent className="card-desc" />
      <TitleInput className="ed-title-input ed-card-link" value={node.attrs.href} placeholder="Link (https://…), optional" onChange={href => updateAttributes({ href })} />
    </NodeViewWrapper>
  )
}
export const Cards = Node.create({
  name: 'cards', group: 'block', content: 'card+', defining: true,
  parseHTML: () => [{ tag: 'div[data-cards]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-cards': '' }), 0],
  addNodeView: () => ReactNodeViewRenderer(CardsView),
})
export const Card = Node.create({
  name: 'card', content: 'paragraph+', defining: true, isolating: true,
  addAttributes: () => ({ title: { default: '' }, href: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-card]', getAttrs: el => ({ title: (el as HTMLElement).getAttribute('data-title') ?? '', href: (el as HTMLElement).getAttribute('data-href') ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-card': '', 'data-title': node.attrs.title, 'data-href': node.attrs.href }), 0],
  addNodeView: () => ReactNodeViewRenderer(CardView),
})
