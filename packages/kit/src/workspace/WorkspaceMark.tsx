import { workspaceColor, workspaceInk, type Workspace } from '@devflow/core/workspace/registry'

/** A workspace's mark: its picture, its emoji, or its first letter on its colour. */
export function WorkspaceMark({ ws, size = 'm' }: { ws: Pick<Workspace, 'name' | 'logo' | 'color'>; size?: 's' | 'm' | 'l' }) {
  const style = { '--ws-color': workspaceColor(ws) } as React.CSSProperties
  if (ws.logo.image) return <span className="ws-mark" data-size={size} style={style} aria-hidden="true"><img src={ws.logo.image} alt="" /></span>
  return (
    <span className="ws-mark" data-size={size} data-ink={workspaceInk(ws)} data-emoji={ws.logo.emoji ? true : undefined} style={style} aria-hidden="true">
      {ws.logo.emoji || [...ws.name.trim()][0]?.toUpperCase() || '·'}
    </span>
  )
}
