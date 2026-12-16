import { isTeamDevice } from './clientAccount'

const MAX_REPORTS = 100
const CLIENT_PATH = /^\/(agendar|clube|cliente)(\/|$)/

/** Tela vista por cliente: link público, ou celular que nunca entrou como equipe. Aqui erro técnico nunca aparece. */
export function isClientScreen(): boolean {
  if (typeof location === 'undefined') return false
  if (CLIENT_PATH.test(location.pathname)) return true
  if (/^\/entrar(\/|$)/.test(location.pathname)) return false
  try {
    return !localStorage.getItem('samuel-session') && !isTeamDevice()
  } catch {
    return true
  }
}

let sent = 0
let countedToken: string | null = null

/** Diagnóstico opcional: qualquer falha aqui deve ser invisível para a operação. */
export async function report(kind: string, data: Record<string, unknown>): Promise<void> {
  try {
    const session = JSON.parse(localStorage.getItem('samuel-session') ?? 'null') as { token?: string } | null
    const token = session?.token ?? null
    const teamPath = typeof location !== 'undefined' && !CLIENT_PATH.test(location.pathname)
    // Falha na tela do cliente também chega ao suporte: é o único jeito de saber, já que ele não vê nada.
    if (!token && kind !== 'falha' && !(teamPath && kind === 'login_erro')) return
    if (countedToken !== (token ?? 'sem-sessao')) {
      countedToken = token ?? 'sem-sessao'
      sent = 0
    }
    if (sent >= MAX_REPORTS) return
    sent += 1
    await fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ kind, data }),
    })
  } catch {
    // Nunca interfere no toque, agendamento ou checkout.
  }
}

export function reportsRemaining(): number {
  return MAX_REPORTS - sent
}

export function resetReportsForTest(): void {
  sent = 0
  countedToken = null
}

function shortTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) return String(target ?? '')
  return `${target.tagName.toLowerCase()}${[...target.classList].slice(0, 2).map((name) => `.${name.slice(0, 20)}`).join('')}`.slice(0, 60)
}

export type TouchRecord = { tipo: string; alvo: string; noTopo: string; horario: string }

export function createTouchBuffer(limit = 15) {
  let items: TouchRecord[] = []
  return {
    add(item: TouchRecord) { items = [...items, item].slice(-limit) },
    get() { return [...items] },
    clear() { items = [] },
  }
}

const touches = createTouchBuffer()
export const recentTouches = () => touches.get()

function trackTouch(event: PointerEvent | MouseEvent) {
  // Não guarda texto digitado, valores de campos nem dados de autenticação.
  if (event.type === 'click' && event instanceof MouseEvent && event.detail > 0) return
  const path = location.pathname
  if (CLIENT_PATH.test(path)) return
  touches.add({
    tipo: event.type === 'pointerdown' && 'pointerType' in event ? `pointerdown:${event.pointerType}` : event.type,
    alvo: shortTarget(event.target),
    noTopo: shortTarget(document.elementFromPoint(event.clientX, event.clientY)),
    horario: new Date().toISOString(),
  })
}

/**
 * Falha de segundo plano que não é do app nem atrapalha o uso: o OneSignal interrompido ou o
 * iPhone fechando a conexão e o armazenamento ao suspender o app. Vai para o diagnóstico, sem tela de erro.
 * "Script error." é como o navegador esconde o erro de um script de outro site: nunca é do app.
 */
export function isBackgroundNoise(error: unknown): boolean {
  if (typeof error === 'string') return /^Script error\.?$/i.test(error.trim())
  if (!error || typeof error !== 'object') return false
  const { name = '', message = '', stack = '' } = error as { name?: string; message?: string; stack?: string }
  return /cdn\.onesignal\.com|OneSignalSDK/i.test(stack)
    || name === 'AbortError'
    || /^Fetch is aborted|Indexed Database server|Connection to Indexed Database/i.test(message)
}

let globalInstalled = false
export function installDiagnostics(onFailure: (error: unknown, action: string) => void): void {
  if (globalInstalled) return
  globalInstalled = true
  const handle = (error: unknown, action: string) => {
    if (!isBackgroundNoise(error)) return onFailure(error, action)
    const e = (typeof error === 'string' ? { message: error } : error) as { message?: string; stack?: string }
    void report('segundo_plano', { acao: action, mensagem: e.message, pilha: e.stack?.slice(0, 400) })
  }
  window.addEventListener('error', (event) => handle(event.error ?? event.message, 'window.error'))
  window.addEventListener('unhandledrejection', (event) => handle(event.reason, 'window.unhandledrejection'))
  document.addEventListener('pointerdown', trackTouch, { capture: true })
  document.addEventListener('click', trackTouch, { capture: true })
}
