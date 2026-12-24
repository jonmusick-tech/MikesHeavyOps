import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** Remount key. Changing it clears a caught error, for example when the route changes. */
  scope: string
  full?: boolean
}

interface State {
  error: Error | null
  scope: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, scope: this.props.scope }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.scope !== state.scope ? { error: null, scope: props.scope } : null
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('HeavyOps screen error', error, info.componentStack)
  }

  private downloadData = () => {
    const data: Record<string, string | null> = {}
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key?.startsWith('heavyops')) data[key] = localStorage.getItem(key)
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'heavyops-recovery.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className={this.props.full ? 'grid min-h-screen place-items-center bg-navy p-4' : 'p-2'}>
        <div className="panel max-w-lg p-5" role="alert">
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold text-navy">This screen stopped working</h1>
          <p className="mt-1 text-sm text-muted">Your data is still saved on this device. Try the screen again, or download a copy of your data first.</p>
          <pre className="scroll-x mt-3 rounded bg-well p-2 text-[11px] text-bad">{this.state.error.message}</pre>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-amber" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button type="button" className="btn btn-ghost" onClick={this.downloadData}>
              Download my data
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
