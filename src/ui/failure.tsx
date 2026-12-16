import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { isClientScreen, recentTouches, report } from '@/integrations/diagnostics'

export type FailureInfo = {
  error?: unknown
  action?: string
  component?: string
  mode?: 'falha' | 'relato'
  sheet?: string
  formState?: Record<string, unknown>
  reload?: boolean
}

type Failure = { codigo: string; texto: string; mode: 'falha' | 'relato'; reload: boolean }
type Snapshot = { current: Failure | null; more: number }
let snapshot: Snapshot = { current: null, more: 0 }
const listeners = new Set<() => void>()
const usedCodes = new Set<string>()
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateFailureCode(random: () => number = Math.random): string {
  return `E-${Array.from({ length: 5 }, () => alphabet[Math.floor(random() * alphabet.length) % alphabet.length]).join('')}`
}

function uniqueCode(): string {
  let code = generateFailureCode()
  while (usedCodes.has(code)) code = generateFailureCode()
  usedCodes.add(code)
  return code
}

function emit(next: Snapshot) {
  snapshot = next
  listeners.forEach((listener) => listener())
}

export function closeFailure() { emit({ current: null, more: 0 }) }
export function failureSnapshot() { return snapshot }

function actorContext(): string {
  try {
    const session = JSON.parse(localStorage.getItem('samuel-session') ?? 'null') as { actor?: { role?: string; name?: string } } | null
    return session?.actor ? `${session.actor.role ?? '?'} · ${session.actor.name ?? '?'}` : 'sem login'
  } catch { return 'indisponível' }
}

export function formatFailureText(data: {
  codigo: string; mode: 'falha' | 'relato'; path: string; action?: string; component?: string; sheet?: string
  message?: string; errorCode?: string; status?: number; requestPath?: string; stack?: string
  date: string; build: string; actor: string; userAgent: string; screen: string; online: string
  touches: ReturnType<typeof recentTouches>; formState?: Record<string, unknown>
}): string {
  const lines = [
    `Código: ${data.codigo}`,
    `Tipo: ${data.mode === 'relato' ? 'Relato: não funcionou' : 'Falha'}`,
    `Onde: ${data.path}`,
    `Ação/comando: ${data.action || 'não identificado'}`,
    data.component && `Componente: ${data.component}`,
    data.sheet && `Folha: ${data.sheet}`,
    `Motivo: ${data.message || (data.mode === 'relato' ? 'Usuário informou que a ação não funcionou.' : 'Erro sem mensagem')}`,
    data.errorCode && `Código do servidor/regra: ${data.errorCode}`,
    data.status !== undefined && `HTTP: ${data.status}`,
    data.requestPath && `Requisição: ${data.requestPath}`,
    `Detalhe técnico:\n${data.stack || 'Stack indisponível'}`,
    `Data/hora: ${data.date}`,
    `Build: ${data.build}`,
    `Logado: ${data.actor}`,
    `Navegador: ${data.userAgent}`,
    `Tela: ${data.screen}`,
    `Conexão: ${data.online}`,
    data.formState && `Estado do formulário: ${JSON.stringify(data.formState)}`,
    `Últimos toques (${data.touches.length}):\n${data.touches.map((t) => `${t.horario} · ${t.tipo} · alvo ${t.alvo} · topo ${t.noTopo}`).join('\n') || 'nenhum'}`,
  ]
  return lines.filter(Boolean).join('\n').slice(0, 3400)
}

export function showFailure(info: FailureInfo = {}): string {
  const codigo = uniqueCode()
  const error = info.error
  const detail = error && typeof error === 'object' ? error as { message?: string; code?: string; status?: number; path?: string; stack?: string } : null
  const texto = formatFailureText({
    codigo, mode: info.mode ?? 'falha', path: typeof location === 'undefined' ? '/' : location.pathname,
    action: info.action, component: info.component, sheet: info.sheet,
    message: detail?.message ?? (error === undefined ? undefined : String(error)),
    errorCode: detail?.code, status: detail?.status, requestPath: detail?.path,
    stack: detail?.stack?.split('\n').slice(0, 6).join('\n'),
    date: new Date().toISOString(), build: typeof __BUILD__ === 'undefined' ? 'desconhecido' : __BUILD__,
    actor: actorContext(), userAgent: typeof navigator === 'undefined' ? 'indisponível' : navigator.userAgent,
    screen: typeof window === 'undefined' ? 'indisponível' : `${window.innerWidth} × ${window.innerHeight}`,
    online: typeof navigator === 'undefined' ? 'indisponível' : navigator.onLine ? 'online' : 'offline',
    touches: recentTouches(), formState: info.formState,
  })
  void report('falha', { codigo, texto })
  // O painel técnico é só para a equipe. O cliente segue usando a tela normalmente.
  if (isClientScreen()) return codigo
  if (snapshot.current) emit({ ...snapshot, more: snapshot.more + 1 })
  else emit({ current: { codigo, texto, mode: info.mode ?? 'falha', reload: Boolean(info.reload) }, more: 0 })
  return codigo
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function FailurePanel() {
  const { current, more } = useSyncExternalStore(subscribe, () => snapshot)
  const [copied, setCopied] = useState(false)
  if (!current || isClientScreen()) return null
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-3 pt-safe" role="dialog" aria-modal="true" aria-label="Detalhes da falha">
      <div className="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-bad/40 bg-surface text-ink shadow-2xl">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-2xl font-semibold text-bad">{current.mode === 'relato' ? 'Relato para o suporte' : 'Algo falhou'}</h2>
          <p className="mt-1 text-sm text-muted">Tire um print desta tela e mande para o suporte.</p>
          <div className="mt-3 font-mono text-3xl font-bold tracking-widest text-brass">{current.codigo}</div>
          {more > 0 && <p className="mt-2 text-sm text-bad">e mais {more} {more === 1 ? 'falha' : 'falhas'}</p>}
        </div>
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-5 py-4 font-mono text-xs leading-relaxed text-ink">{current.texto}</pre>
        <div className="pb-safe flex flex-wrap gap-2 border-t border-line px-5 pt-3">
          <button className="min-h-11 rounded-xl bg-brass px-4 font-bold text-brass-ink" onClick={() => {
            void navigator.clipboard.writeText(current.texto).then(() => setCopied(true)).catch(() => setCopied(false))
          }}>{copied ? 'Copiado' : 'Copiar detalhes'}</button>
          {current.reload && <button className="min-h-11 rounded-xl bg-raised px-4 font-bold" onClick={() => location.reload()}>Recarregar</button>}
          <button className="min-h-11 rounded-xl bg-raised px-4 font-bold" onClick={() => { setCopied(false); closeFailure() }}>Fechar</button>
        </div>
      </div>
    </div>, document.body,
  )
}
