import { Component, type ErrorInfo, type ReactNode } from 'react'
import './ErrorBoundary.css'

type ErrorBoundaryProps = {
  children: ReactNode
}

type ErrorBoundaryState = {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Erro não tratado na interface:', error, errorInfo.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="error-boundary">
          <section aria-labelledby="error-boundary-title" className="error-boundary-card" role="alert">
            <h1 id="error-boundary-title">Não foi possível carregar o aplicativo.</h1>
            <p>Recarregue a página para tentar novamente.</p>
            <button onClick={() => window.location.reload()} type="button">
              Recarregar página
            </button>
          </section>
        </main>
      )
    }

    return this.props.children
  }
}
