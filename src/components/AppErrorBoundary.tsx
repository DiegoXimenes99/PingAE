import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportAppError } from '../lib/appErrors'

interface Props { children: ReactNode }
interface State { crashed: boolean }

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { crashed: false }

  static getDerivedStateFromError(): State {
    return { crashed: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    reportAppError('Erro ao renderizar a interface', error)
  }

  render() {
    if (this.state.crashed) return <main className="app-error-fallback">A tela encontrou um erro. Veja o aviso fixo no topo para os detalhes.</main>
    return this.props.children
  }
}
