const MAX_REPORTS = 100
let sent = 0
let countedToken: string | null = null

/** Diagnóstico opcional: qualquer falha aqui deve ser invisível para a operação. */
export async function report(kind: string, data: Record<string, unknown>): Promise<void> {
  try {
    const session = JSON.parse(localStorage.getItem('samuel-session') ?? 'null') as { token?: string } | null
    if (!session?.token) return
    if (countedToken !== session.token) {
      countedToken = session.token
      sent = 0
    }
    if (sent >= MAX_REPORTS) return
    sent += 1
    await fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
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
  return `${target.tagName.toLowerCase()}${[...target.classList].slice(0, 3).map((name) => `.${name.slice(0, 32)}`).join('')}`.slice(0, 120)
}

function errorData(value: unknown) {
  return {
    mensagem: value instanceof Error ? value.message.slice(0, 500) : String(value).slice(0, 500),
    stack: value instanceof Error ? value.stack?.slice(0, 800) : undefined,
    userAgent: navigator.userAgent,
  }
}

let globalInstalled = false
export function installDiagnostics(): void {
  if (globalInstalled) return
  globalInstalled = true
  window.addEventListener('error', (event) => { void report('erro_window', errorData(event.error ?? event.message)) })
  window.addEventListener('unhandledrejection', (event) => { void report('rejeicao_window', errorData(event.reason)) })
}

export function watchBookingTouches(): () => void {
  const track = (event: MouseEvent | PointerEvent) => {
    const x = event.clientX
    const y = event.clientY
    const sheet = document.querySelector('[role="dialog"][aria-label="Novo agendamento"], [role="dialog"][aria-label="Encaixe"]')
    void report('toque_agendamento', {
      type: event.type,
      pointerType: 'pointerType' in event ? event.pointerType : undefined,
      x, y,
      alvo: shortTarget(event.target),
      noTopo: shortTarget(document.elementFromPoint(x, y)),
      dentroDaFolha: Boolean(sheet?.contains(event.target as Node)),
      userAgent: navigator.userAgent,
      largura: window.innerWidth,
      altura: window.innerHeight,
    })
  }
  document.addEventListener('pointerdown', track, { capture: true })
  document.addEventListener('click', track, { capture: true })
  return () => {
    document.removeEventListener('pointerdown', track, { capture: true })
    document.removeEventListener('click', track, { capture: true })
  }
}
