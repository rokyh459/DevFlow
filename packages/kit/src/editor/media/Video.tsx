import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { RotateCcw, HardDrive, Loader2, Video as VideoIcon } from 'lucide-react'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { embedOf, widthOf } from '@devflow/core/docs/embed'
import { download } from '../../data/format'
import { VideoPlayer } from '../../files/MediaPlayer'
import { useSources, Ask } from './sources'
import { useFileUrl, FromApp, Kept } from './Kept'
import { toast } from './context'
import { Resizable } from './Resizable'

/* ─────────── Video ─────────── */

function VideoView({ node, updateAttributes, selected, deleteNode, editor, getPos }: ReactNodeViewProps) {
  const from = useSources('video', { node, updateAttributes, editor, getPos })
  const src = String(node.attrs.src ?? '')
  const file = useFileUrl(src)
  const save = () => {
    if (file.data && file.file) download(file.file.name, base64ToBytes(file.data) as BlobPart, file.file.mime)
    else window.open(src, '_blank', 'noopener')
  }
  const linkTo = (url: string) => {
    if (/^https:\/\/.+\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i.test(url)) return updateAttributes({ src: url })
    const e = embedOf(url)
    if (!e) return toast('Use a link that starts with https://')
    // A player (YouTube, Vimeo, Loom …) is an embed.
    const at = getPos()
    if (at !== undefined) editor.chain().insertContentAt({ from: at, to: at + node.nodeSize }, { type: 'embed', attrs: { src: url, width: null, height: null } }).run()
  }
  if (!src) return (
    <NodeViewWrapper className="ed-media" data-selected={selected || undefined}>
      {from.pickers}
      <Ask icon={<VideoIcon size={16} />} title="Add a video" onRemove={() => deleteNode()} working={from.working} groups={from.groups}
        link="Or paste a video link" linkHint="Embed" onLink={linkTo} />
    </NodeViewWrapper>
  )
  return (
    <NodeViewWrapper className="ed-media">
      <Resizable width={widthOf(node.attrs.width)} selected={selected} onSize={({ width }) => updateAttributes({ width })}>
        {file.url ? <FromApp className="doc-video"><VideoPlayer src={file.url} title={file.file?.name ?? 'Video'} onDownload={save} /></FromApp>
          : file.trashed ? <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><VideoIcon size={16} />This video is in Trash</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" onClick={() => void file.restore()}><RotateCcw size={14} />Bring it back</button></div>
          </div>
          : <div className="ed-ask" contentEditable={false}>
            <p className="ed-ask-title"><VideoIcon size={16} />This video isn’t on this computer yet</p>
            <div className="ed-ask-row"><button type="button" className="ed-ask-btn primary" disabled={file.fetching === 'yes'} onClick={() => void file.fetchIt()}>{file.fetching === 'yes' ? <Loader2 size={14} className="spin" /> : <HardDrive size={14} />}Fetch it</button></div>
          </div>}
        {file.id && <Kept src={src} shown="video" editor={editor} getPos={getPos} node={node} deleteNode={deleteNode} />}
      </Resizable>
    </NodeViewWrapper>
  )
}
export const Video = Node.create({
  name: 'video', group: 'block', atom: true, draggable: true, selectable: true,
  // An attached video's "file:…" goes in data-src, as for pictures.
  addAttributes: () => ({
    src: { default: '', parseHTML: el => el.getAttribute('data-src') ?? el.getAttribute('src') ?? '', renderHTML: a => (/^file:/.test(a.src) ? { 'data-src': a.src } : { src: a.src }) },
    width: { default: null },
  }),
  parseHTML: () => [{ tag: 'video[data-src]' }, { tag: 'video[src]' }],
  renderHTML: ({ HTMLAttributes }) => ['video', mergeAttributes(HTMLAttributes, { controls: '' })],
  addNodeView: () => ReactNodeViewRenderer(VideoView),
})
