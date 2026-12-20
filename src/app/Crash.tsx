import React, { type ReactNode } from 'react'

/**
 * Catches an error while a page is drawn, so one broken page shows what went wrong under the sidebar instead of
 * leaving the whole window blank. Going to another page tries again.
 */
export class Crash extends React.Component<{ children: ReactNode; place: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('DevFlow: a page broke', error, info.componentStack) }
  componentDidUpdate(before: { place: string }) { if (before.place !== this.props.place && this.state.error) this.setState({ error: null }) }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const text = `${error.name}: ${error.message}\n${error.stack ?? ''}`
    return (
      <div className="crash" role="alert">
        <h1>This page broke</h1>
        <p className="muted">The rest of DevFlow still works. Copy what went wrong and send it along, then try again.</p>
        <pre>{text}</pre>
        <div className="button-row">
          <button type="button" className="btn small primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(text)}>Copy</button>
        </div>
      </div>
    )
  }
}
