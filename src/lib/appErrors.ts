export interface AppProblem {
  id: number
  context: string
  message: string
  code?: string
  details?: string
  hint?: string
  stack?: string
  occurredAt: string
}

const APP_ERROR_EVENT = 'pingrj:app-error'

function field(error: unknown, key: string): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const value = (error as Record<string, unknown>)[key]
  return typeof value === 'string' && value.length ? value : undefined
}

export function reportAppError(context: string, error: unknown) {
  const problem: AppProblem = {
    id: Date.now() + Math.random(),
    context,
    message: error instanceof Error ? error.message : typeof error === 'string' ? error : field(error, 'message') ?? 'Erro sem mensagem retornada.',
    code: field(error, 'code'),
    details: field(error, 'details'),
    hint: field(error, 'hint'),
    stack: error instanceof Error ? error.stack : field(error, 'stack'),
    occurredAt: new Date().toLocaleTimeString(),
  }
  window.dispatchEvent(new CustomEvent<AppProblem>(APP_ERROR_EVENT, { detail: problem }))
}

export function appErrorEventName() {
  return APP_ERROR_EVENT
}
