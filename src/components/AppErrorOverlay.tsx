import { useEffect, useState } from 'react'
import { AlertTriangle, Copy, X } from 'lucide-react'
import { appErrorEventName, type AppProblem, reportAppError } from '../lib/appErrors'

export default function AppErrorOverlay() {
  const [problems, setProblems] = useState<AppProblem[]>([])

  useEffect(() => {
    const onReported = (event: Event) => {
      const problem = (event as CustomEvent<AppProblem>).detail
      setProblems((current) => [...current, problem].slice(-8))
    }
    const onRuntimeError = (event: Event) => {
      const errorEvent = event as ErrorEvent
      if (errorEvent.message) {
        reportAppError('Erro de execução', errorEvent.error ?? errorEvent.message)
      } else {
        const target = errorEvent.target
        const resource = target instanceof HTMLElement
          ? `${target.tagName.toLowerCase()}${'src' in target ? `: ${String((target as HTMLImageElement).src)}` : ''}`
          : 'recurso da página'
        reportAppError('Falha ao carregar recurso', resource)
      }
    }
    const onUnhandledRejection = (event: PromiseRejectionEvent) => reportAppError('Falha assíncrona não tratada', event.reason)

    window.addEventListener(appErrorEventName(), onReported)
    window.addEventListener('error', onRuntimeError, true)
    window.addEventListener('unhandledrejection', onUnhandledRejection)
    return () => {
      window.removeEventListener(appErrorEventName(), onReported)
      window.removeEventListener('error', onRuntimeError, true)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
    }
  }, [])

  const dismiss = (id: number) => setProblems((current) => current.filter((problem) => problem.id !== id))
  const copyProblem = async (problem: AppProblem) => {
    const text = [problem.context, problem.message, problem.code && `Código: ${problem.code}`, problem.details && `Detalhes: ${problem.details}`, problem.hint && `Sugestão: ${problem.hint}`, problem.stack].filter(Boolean).join('\n')
    try { await navigator.clipboard.writeText(text) } catch { /* A cópia pode não funcionar em uma página local sem HTTPS. */ }
  }

  if (!problems.length) return null
  return <aside className="app-error-overlay" role="alert" aria-live="assertive" aria-label="Erros da aplicação">
    <div className="app-error-heading"><AlertTriangle size={19}/><strong>Erro no PingAE</strong><span>{problems.length > 1 ? `${problems.length} avisos` : problems[0].occurredAt}</span><button type="button" onClick={() => setProblems([])} aria-label="Fechar erros exibidos"><X size={18}/></button></div>
    <div className="app-error-list">{problems.map((problem) => <article className="app-error-item" key={problem.id}>
      <div className="app-error-context">{problem.context}</div>
      <p>{problem.message}</p>
      {problem.code && <p><strong>Código:</strong> {problem.code}</p>}
      {problem.details && <p><strong>Detalhes:</strong> {problem.details}</p>}
      {problem.hint && <p><strong>Supabase sugere:</strong> {problem.hint}</p>}
      {problem.stack && <details><summary>Detalhes técnicos</summary><pre>{problem.stack}</pre></details>}
      <button type="button" className="app-error-copy" onClick={() => void copyProblem(problem)}><Copy size={14}/>Copiar erro</button>
      <button type="button" className="app-error-dismiss" onClick={() => dismiss(problem.id)}>Entendi, fechar este erro</button>
    </article>)}</div>
  </aside>
}
