import React, { type ReactNode } from 'react'
import { useUi } from '@devflow/kit/data/state'
import { useRenewal } from './update'

interface Props {
  children: ReactNode
  /** Another place tries again. */
  place: string
  /** Around everything: nothing else is left to work. */
  whole?: boolean
  /** Beside the page, which goes on without it: only a notice, and only when it was asked for. */
  aside?: { asked: boolean }
}

/**
 * Catches an error while a page is drawn, so one broken page shows what went wrong under the sidebar instead of
 * leaving the whole window blank. Going to another page tries again.
 */
export class Crash extends React.Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('DevFlow: a page broke', error, info.componentStack)
    const { again, coming } = useRenewal.getState()
    if (this.props.aside?.asked && !coming) useUi.getState().toast({ text: 'This couldn’t be opened.', tone: 'error', ...(again ? { action: { label: 'Reload', run: again } } : {}) })
  }
  componentDidUpdate(before: Props) { if (before.place !== this.props.place && this.state.error) this.setState({ error: null }) }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return this.props.aside ? null : <Broken error={error} whole={this.props.whole} retry={() => this.setState({ error: null })} />
  }
}

function Broken({ error, whole, retry }: { error: Error; whole?: boolean; retry: () => void }) {
  const { coming, again } = useRenewal()
  if (coming) return <p className="renewing muted" role="status">Loading the rest of DevFlow…</p>
  const text = `${error.name}: ${error.message}\n${error.stack ?? ''}`
  return (
    <div className="crash" role="alert">
      <h1>{whole ? 'DevFlow broke' : 'This page broke'}</h1>
      {!whole && <p className="muted">The rest of DevFlow still works.</p>}
      <pre>{text}</pre>
      <div className="button-row">
        <button type="button" className="btn small primary" onClick={again ?? retry}>Try again</button>
        <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(text)}>Copy</button>
      </div>
    </div>
  )
}
