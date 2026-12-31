import { useEffect, useState } from 'react'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Globe, Play } from 'lucide-react'
import { embedOf, heightOf, widthOf } from '@devflow/core/docs/embed'
import { allowYoutube, youtubeReady } from '@devflow/core/docs/youtube'
import { toast } from './context'
import { Ask } from './sources'
import { Resizable } from './Resizable'

/* ─────────── Embed ─────────── */

/** A YouTube video before YouTube is allowed: its picture, and the one click that lets it play here. */
function YoutubeGate({ src, onAllow }: { src: string; onAllow: () => void }) {
  const id = /\/embed\/([\w-]+)/.exec(src)?.[1]
  const [asking, setAsking] = useState(false)
  return (
    <div className="ed-yt" contentEditable={false}>
      {id && <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" draggable={false} />}
      <div className="ed-yt-ask">
        <button type="button" className="ed-ask-btn primary" disabled={asking} onClick={async () => {
          setAsking(true)
          const ok = await allowYoutube().catch(() => false)
          setAsking(false)
          if (ok) onAllow(); else toast('YouTube wasn’t allowed. Watch it on YouTube.')
        }}><Play size={14} />Play here</button>
        <p>Allow YouTube to play videos here.</p>
      </div>
    </div>
  )
}

function EmbedView({ node, updateAttributes, selected, deleteNode }: ReactNodeViewProps) {
  const src = String(node.attrs.src ?? '')
  const e = src ? embedOf(src) : null
  const [youtube, setYoutube] = useState<boolean | null>(null)
  useEffect(() => { if (e?.provider === 'YouTube' && youtube === null) void youtubeReady().then(setYoutube) }, [e?.provider, youtube])
  if (!src || !e) return (
    <NodeViewWrapper className="ed-media" data-selected={selected || undefined}>
      <Ask icon={<Globe size={16} />} title="Embed a page" onRemove={() => deleteNode()} link="Paste a link: YouTube, Figma, Google Docs, Maps…" linkHint="Embed"
        onLink={url => embedOf(url) ? updateAttributes({ src: url }) : toast('Use a link that starts with https://')} />
    </NodeViewWrapper>
  )
  // Until a height is dragged, it keeps the player's own shape at any width.
  const height = heightOf(node.attrs.height)
  return (
    <NodeViewWrapper className="ed-media ed-embed" style={{ ['--ratio' as string]: String(e.ratio) }}>
      <Resizable width={widthOf(node.attrs.width)} height={height} selected={selected} onSize={s => updateAttributes(s.height !== undefined ? { height: s.height } : { width: s.width })}>
        <div className="ed-embed-bar" contentEditable={false}>
          <Globe size={13} aria-hidden /><span>{e.provider}</span>
          <a href={src} target="_blank" rel="noreferrer noopener" title={src}>Open</a>
          <button type="button" onClick={() => updateAttributes({ src: '' })}>Change</button>
        </div>
        {e.provider === 'YouTube' && !youtube ? <YoutubeGate src={e.src} onAllow={() => setYoutube(true)} />
          : <iframe src={e.src} title={e.provider} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms" />}
      </Resizable>
    </NodeViewWrapper>
  )
}
export const EmbedNode = Node.create({
  name: 'embed', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes: () => ({ src: { default: '' }, width: { default: null }, height: { default: null } }),
  parseHTML: () => [{ tag: 'div[data-embed]', getAttrs: el => ({ src: (el as HTMLElement).getAttribute('data-embed') }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-embed': node.attrs.src })],
  addNodeView: () => ReactNodeViewRenderer(EmbedView),
})
