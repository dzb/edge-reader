import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/** Keep an unexpected render failure from leaving the whole app blank. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Edge Reader render error', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="app-crash">
        <h2>阅读器遇到了问题</h2>
        <p>{this.state.error.message || '发生了未知错误。'}</p>
        <button className="btn primary" onClick={() => window.location.reload()}>
          重新加载
        </button>
      </div>
    )
  }
}
