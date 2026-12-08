const MAX_REPORTS = 100
let sent = 0
let countedToken: string | null = null

/** Diagnóstico opcional: qualquer falha aqui deve ser invisível para a operação. */
export async function report(kind: string, data: Record<string, unknown>): Promise<void> {
  try {
    const session = JSON.parse(localStorage.getItem('samuel-session') ?? 'null') as { token?: string } | null
    const token = session?.token ?? null
    const teamPath = typeof location !== 'undefined' && !/^\/(agendar|clube|cliente)(\/|$)/.test(location.pathname)
    if (!token && !(teamPath && (kind === 'login_erro' || kind === 'falha'))) return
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
  if (/^\/(agendar|clube|cliente)(\/|$)/.test(path)) return
  touches.add({
    tipo: event.type === 'pointerdown' && 'pointerType' in event ? `pointerdown:${event.pointerType}` : event.type,
    alvo: shortTarget(event.target),
    noTopo: shortTarget(document.elementFromPoint(event.clientX, event.clientY)),
    horario: new Date().toISOString(),
  })
}

let globalInstalled = false
export function installDiagnostics(onFailure: (error: unknown, action: string) => void): void {
  if (globalInstalled) return
  globalInstalled = true
  window.addEventListener('error', (event) => onFailure(event.error ?? event.message, 'window.error'))
  window.addEventListener('unhandledrejection', (event) => onFailure(event.reason, 'window.unhandledrejection'))
  document.addEventListener('pointerdown', trackTouch, { capture: true })
  document.addEventListener('click', trackTouch, { capture: true })
}
