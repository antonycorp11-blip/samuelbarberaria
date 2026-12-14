// Servidor da barbearia. Chaves e regras finais ficam aqui, nunca no aparelho.
import { buildStarter } from '../src/data/starter'
import { bookOnline, cancelAppointment, OCCUPYING } from '../src/domain/agenda'
import { runAutomations } from '../src/domain/automations'
import { clientAreaView, registerClient } from '../src/domain/clientArea'
import { COMMANDS } from '../src/domain/commands'
import { upsertBarber } from '../src/domain/team'
import { SYSTEM_ACTOR, type Ctx } from '../src/domain/engine'
import { DomainError } from '../src/domain/errors'
import { validGtin } from '../src/domain/stock'
import { CANCEL_MARKER } from '../src/domain/messages'
import { claimMessages, settleMessage } from '../src/domain/outbox'
import {
  linkGateway, markRemoteClosed, recordGatewayPayment, recordGatewayRefund, recordPixRefused, remoteToClose, startOnlineSubscription,
  syncGatewayStatus, syncPixAuthorization, validCpf, warnTeam,
} from '../src/domain/gateway'
import { viewFor, type Change } from '../src/domain/sync'
import { dateKey, timeOf } from '../src/domain/time'
import { formatBRL } from '../src/domain/money'
import { PUSH_TEAM_ID } from '../src/domain/push'
import { emptyState, type Actor, type DbState } from '../src/domain/types'
import { asaas, AsaasError, PAID_STATUSES, validWebhookToken, type AsaasEnv } from './asaas'
import { processOutbox, type OutboxMessage } from './outbox'
import { mailSettings } from './email'
import { createSession, readSession } from './session'
import type { Database, ServerStore } from './store'

/** Limitador de requisições da Cloudflare (binding `ratelimits`). */
export interface RateLimiter {
  limit(o: { key: string }): Promise<{ success: boolean }>
}

export interface Env extends AsaasEnv {
  PUBLIC_LIMITER?: RateLimiter
  AUTH_LIMITER?: RateLimiter
  TEST_KEY?: string
  SESSION_SECRET?: string
  STORE_SECRET?: string
  SUPABASE_URL?: string
  SUPABASE_KEY?: string
  GMAIL_USER?: string
  GMAIL_APP_PASSWORD?: string
  MAIL_FROM_NAME?: string
  /** Remetente que o cliente vê. Sem valor, é o próprio GMAIL_USER. */
  MAIL_FROM?: string
  ONESIGNAL_APP_ID?: string
  ONESIGNAL_REST_API_KEY?: string
  COSMOS_TOKEN?: string
  APP_URL?: string
  // Só para testes locais.
  SMTP_HOST?: string
  SMTP_PORT?: string
  SMTP_SECURE?: string
  ONESIGNAL_API_URL?: string
}

export interface Notification {
  channel: 'email' | 'push'
  to: string
  subject: string
  body: string
}

export type EmailSender = (env: Env, n: Notification) => Promise<void>

export interface Deps {
  env: Env
  store: ServerStore
  db: Database
  sendEmail: EmailSender
  http?: typeof fetch
  /** Trabalho que continua depois da resposta, como enviar a fila. */
  later: (work: Promise<unknown>) => void
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (message: string, status: number) => json({ error: { message } }, status)

/** OneSignal responde 200 mesmo sem entregar a ninguém, por isso a resposta é conferida. */
export async function sendPush(env: Env, n: Notification, http: typeof fetch = fetch) {
  const res = await http(`${env.ONESIGNAL_API_URL ?? 'https://api.onesignal.com'}/notifications`, {
    method: 'POST',
    headers: { Authorization: `Key ${env.ONESIGNAL_REST_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      app_id: env.ONESIGNAL_APP_ID,
      target_channel: 'push',
      // Vai para os aparelhos ligados à equipe, sem depender dos segmentos do painel.
      include_aliases: { external_id: [PUSH_TEAM_ID] },
      headings: { en: n.subject, pt: n.subject },
      contents: { en: n.body, pt: n.body },
      web_url: env.APP_URL ? `${env.APP_URL}/agenda` : undefined,
      chrome_web_icon: env.APP_URL ? `${env.APP_URL}/icon-192.png` : undefined,
    }),
  })
  const data = (await res.json().catch(() => ({}))) as { id?: string; errors?: unknown }
  if (!res.ok) throw new Error(`OneSignal ${res.status}: ${JSON.stringify(data.errors ?? data)}`)
  if (!data.id) throw new Error(`Nenhum aparelho recebeu o push: ${JSON.stringify(data.errors ?? 'sem detalhes')}`)
}

/** Traduz a falha para o formato que a fila entende (ver isAccountProblem). */
export function describeError(e: unknown) {
  const message = e instanceof Error ? e.message : String(e)
  const auth = /\b53[45]\b|BadCredentials|Invalid credentials|authentication|Failed to authenticate/i.test(message)
  return { code: auth ? 'EAUTH' : undefined, message }
}

function parseNotification(raw: unknown): Notification | null {
  const n = raw as Partial<Notification> | null
  if (!n || (n.channel !== 'email' && n.channel !== 'push')) return null
  if (typeof n.subject !== 'string' || typeof n.body !== 'string' || typeof n.to !== 'string') return null
  if (!n.subject.trim() || !n.body.trim() || n.subject.length > 200 || n.body.length > 5000) return null
  // Quebra de linha no destinatário ou assunto permitiria injetar cabeçalhos no e-mail.
  if (/[\r\n]/.test(n.subject + n.to)) return null
  if (n.channel === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(n.to)) return null
  return n as Notification
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** O aparelho sugere os ids para os dois lados chegarem ao mesmo resultado. Quem define o resto é o servidor. */
function ctxFactory(actor: Actor, ids: string[] = []) {
  return (): Ctx => {
    let next = 0
    return { now: new Date().toISOString(), actor, id: () => ids[next++] ?? crypto.randomUUID() }
  }
}

const systemCtx = ctxFactory(SYSTEM_ACTOR)
const PUBLIC_ACTOR: Actor = { role: 'barber', barberId: null, name: 'Cliente (online)' }
/** Cancelamento pelo link do e-mail: o link assinado é a autorização, e vale só para aquele horário. */
const CLIENT_LINK_ACTOR: Actor = { role: 'owner', barberId: null, name: 'Cliente (link do e-mail)' }

/** Link assinado: só quem recebeu o link consegue usar aquele código. */
async function signedToken(purpose: string, id: string, env: Env) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET ?? ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${purpose}:${id}`)))
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const cancelToken = (appointmentId: string, env: Env) => signedToken('cancelar', appointmentId, env)

async function validCancelToken(appointmentId: string, token: string | null, env: Env, purpose = 'cancelar') {
  if (!appointmentId || !token || !env.SESSION_SECRET) return false
  const expected = await signedToken(purpose, appointmentId, env)
  if (expected.length !== token.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i)
  return diff === 0
}

/** Só o necessário para mostrar horários livres. Nenhum dado de cliente sai por aqui. */
export function publicView(s: DbState, now: string): DbState {
  const today = dateKey(now)
  return {
    ...emptyState(),
    settings: { ...s.settings, feeBps: emptyState().settings.feeBps, subscriptionCommissionBps: 0, asaasFees: undefined, pixKey: '', pixCity: undefined },
    services: s.services.filter((x) => x.active).map((x) => ({ ...x, commissionBps: null })),
    plans: s.plans.filter((p) => p.active),
    barbers: s.barbers
      .filter((b) => b.active)
      .map((b) => ({ ...b, email: '', phone: '', serviceBps: 0, productBps: 0 })),
    appointments: s.appointments
      .filter((a) => OCCUPYING.includes(a.status) && dateKey(a.start) >= today)
      .map((a) => ({ ...a, clientId: '', notes: '', serviceIds: [], saleId: null, source: 'staff' as const })),
    blocks: s.blocks.filter((b) => dateKey(b.end) >= today).map((b) => ({ ...b, reason: '' })),
  }
}

/** Roda as automações, se pedido, e entrega a fila. */
export async function deliver(deps: Deps, automations = false) {
  const { store, env, sendEmail, http } = deps
  if (automations) {
    await store.execute(runAutomations, undefined, systemCtx)
    await closeAbandonedPix(deps)
  }
  const settle = (id: string, status: 'sent' | 'failed' | 'queued', attempts?: number, error?: string) =>
    store.execute(settleMessage, { id, status, attempts, error }, systemCtx)
  const toNotification = (m: OutboxMessage): Notification => ({ channel: m.channel, to: m.recipient, subject: m.subject, body: m.body })
  const withLinks = async (n: Notification): Promise<Notification> => {
    let body = n.body
    for (const [marker, id] of [...n.body.matchAll(CANCEL_MARKER)]) {
      body = body.replace(marker, `${env.APP_URL ?? ''}/agendar/cancelar?id=${encodeURIComponent(id as string)}&t=${await cancelToken(id as string, env)}`)
    }
    return { ...n, body }
  }
  return processOutbox({
    claim: async () =>
      (await store.execute(claimMessages, undefined, systemCtx)).map((m) => ({
        id: m.id, channel: m.channel, recipient: m.to, subject: m.subject, body: m.body, attempts: m.attempts ?? 0,
      })),
    sendEmail: async (m) => {
      try {
        await sendEmail(env, await withLinks(toNotification(m)))
      } catch (e) {
        throw Object.assign(new Error(describeError(e).message), { code: describeError(e).code })
      }
    },
    sendPush: (m) => sendPush(env, toNotification(m), http),
    markSent: async (id) => void (await settle(id, 'sent')),
    requeue: async (id, attempts, error) => void (await settle(id, 'queued', attempts, error)),
    markFailed: async (id, attempts, error) => void (await settle(id, 'failed', attempts, error)),
  })
}

/**
 * No Pix, a assinatura nasce no Asaas antes do pagamento. Quem desistiu sai do app e precisa
 * sair do Asaas também, senão continua recebendo cobranças.
 */
export async function closeAbandonedPix(deps: Deps) {
  const pay = asaas(deps.env, deps.http)
  if (!pay.configured) return
  const { state } = await deps.store.current()
  for (const { id, externalId } of remoteToClose(state.subscriptions)) {
    try {
      await pay.deleteSubscription(externalId)
    } catch (e) {
      // Já removida lá: só falta marcar. Outros erros tentam de novo na próxima rodada.
      if (!(e instanceof AsaasError) || e.status !== 404) {
        console.error('Não foi possível encerrar a assinatura no Asaas', externalId, e instanceof Error ? e.message : e)
        continue
      }
    }
    await deps.store.execute(markRemoteClosed, { subscriptionId: id }, systemCtx)
  }
}

/** Quem dispara muitos pedidos seguidos é barrado. Sem o limitador configurado, segue sem ele. */
async function tooMany(req: Request, limiter: RateLimiter | undefined, scope: string) {
  if (!limiter) return false
  const ip = req.headers.get('cf-connecting-ip') ?? 'sem-ip'
  const { success } = await limiter.limit({ key: `${scope}:${ip}` })
  return !success
}

const LIMITED: Record<string, 'public' | 'auth'> = {
  '/api/public/book': 'public',
  '/api/public/club/subscribe': 'public',
  '/api/public/appointment/cancel': 'public',
  '/api/public/client/login': 'auth',
  '/api/public/client/register': 'auth',
  '/api/auth/login': 'auth',
  '/api/auth/setup': 'auth',
  '/api/auth/reset': 'auth',
}

async function receiveLog(req: Request, db: Database, allowedKinds?: readonly string[]): Promise<Response> {
  try {
    const raw = await req.text()
    if (raw.length > 6000) return json({ ok: true })
    const body = JSON.parse(raw) as { kind?: unknown; data?: unknown }
    if (typeof body?.kind !== 'string' || !body.kind || body.kind.length > 40 ||
        (allowedKinds && !allowedKinds.includes(body.kind)) ||
        body.data === null || typeof body.data !== 'object' ||
        new TextEncoder().encode(JSON.stringify(body.data)).length > 4096) return json({ ok: true })
    await db.log(body.kind, body.data)
  } catch {
    // Falha de telemetria nunca afeta a operação da equipe.
  }
  return json({ ok: true })
}

async function publicRoutes(path: string, req: Request, deps: Deps): Promise<Response | null> {
  const { env, store, db } = deps
  if (path === '/api/log' && req.method === 'POST' && !req.headers.has('authorization')) {
    const body = await req.clone().json().catch(() => null) as { kind?: unknown } | null
    if (body?.kind !== 'login_erro' && body?.kind !== 'falha') return null
    if (await tooMany(req, env.AUTH_LIMITER, 'diagnostico-login')) return json({ ok: true })
    return receiveLog(req, db, ['login_erro', 'falha'])
  }
  const scope = req.method === 'POST' ? LIMITED[path] : undefined
  if (scope && (await tooMany(req, scope === 'public' ? env.PUBLIC_LIMITER : env.AUTH_LIMITER, scope))) {
    return fail('Muitas tentativas seguidas. Aguarde um minuto.', 429)
  }
  if (path === '/api/config' && req.method === 'GET') return json({ oneSignalAppId: env.ONESIGNAL_APP_ID ?? null })

  if (path === '/api/auth/state' && req.method === 'GET') return json({ needsSetup: (await db.staffCount()) === 0 })

  if (path === '/api/public/state' && req.method === 'GET') {
    const { state } = await store.current()
    return json(publicView(state, new Date().toISOString()))
  }

  if (path === '/api/public/book' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const serviceIds = b?.serviceIds
    if (
      !b || typeof b.name !== 'string' || typeof b.phone !== 'string' || typeof b.email !== 'string' || typeof b.barberId !== 'string' ||
      typeof b.start !== 'string' || !ISO_INSTANT.test(b.start) || (b.birthDate !== undefined && typeof b.birthDate !== 'string') ||
      !Array.isArray(serviceIds) || serviceIds.some((x) => typeof x !== 'string') ||
      b.name.length > 100 || b.phone.length > 30 || b.email.length > 200
    ) {
      return fail('Dados inválidos.', 400)
    }
    // Página antiga guardada no celular, ainda sem o campo: explica em vez de "dados inválidos".
    if (typeof b.birthDate !== 'string' || !b.birthDate || b.birthDate.length > 10) {
      return fail('Atualize a página e informe sua data de nascimento.', 400)
    }
    const appt = await store.execute(bookOnline, {
      name: b.name, phone: b.phone, email: b.email, birthDate: b.birthDate, serviceIds: serviceIds as string[], barberId: b.barberId, start: b.start,
      marketingOptIn: b.marketingOptIn === true, coupon: typeof b.coupon === 'string' ? b.coupon.slice(0, 20) : null,
      referrerPhone: typeof b.referrerPhone === 'string' ? b.referrerPhone.slice(0, 30) : null,
    }, ctxFactory(PUBLIC_ACTOR))
    deps.later(deliver(deps))
    // O celular fica conectado à conta do cliente quando o e-mail confere com o cadastro (ou o cadastro é novo).
    const { state } = await store.current()
    const client = state.clients.find((c) => c.id === appt.clientId)
    const account = client && client.email === b.email.trim().toLowerCase()
      ? { id: client.id, t: await signedToken('cliente', client.id, env), name: client.name }
      : null
    return json({ start: appt.start, end: appt.end, barberId: appt.barberId, account })
  }

  if (path === '/api/public/client/login' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { email?: unknown; password?: unknown } | null
    // Página antiga guardada no celular, ainda com celular e nascimento.
    if (b && b.email === undefined) return fail('Atualize a página para entrar com e-mail e senha.', 400)
    if (typeof b?.email !== 'string' || typeof b.password !== 'string' || b.email.length > 200 || b.password.length > 200) {
      return fail('Informe e-mail e senha.', 400)
    }
    const found = await db.clientLogin(b.email, b.password)
    if (found?.locked) return fail('Muitas tentativas. Aguarde 15 minutos.', 429)
    const client = found?.clientId ? (await store.current()).state.clients.find((c) => c.id === found.clientId) : undefined
    if (!client) return fail('E-mail ou senha incorretos. Primeira vez aqui? Crie sua conta.', 401)
    return json({ id: client.id, t: await signedToken('cliente', client.id, env), name: client.name })
  }

  if (path === '/api/public/client/register' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (
      !b || typeof b.name !== 'string' || typeof b.phone !== 'string' || typeof b.email !== 'string' || typeof b.birthDate !== 'string' ||
      typeof b.password !== 'string' || b.name.length > 100 || b.phone.length > 30 || b.email.length > 200 || b.birthDate.length > 10 || b.password.length > 200
    ) {
      return fail('Dados inválidos.', 400)
    }
    // Confere e-mail e senha antes, para uma tentativa recusada não deixar cadastro sobrando.
    await db.clientRegister(b.email, b.password, null)
    const id = await store.execute(registerClient, { name: b.name, phone: b.phone, email: b.email, birthDate: b.birthDate }, ctxFactory(PUBLIC_ACTOR))
    await db.clientRegister(b.email, b.password, id)
    deps.later(deliver(deps))
    const client = (await store.current()).state.clients.find((c) => c.id === id)
    return json({ id, t: await signedToken('cliente', id, env), name: client?.name ?? '' })
  }

  if (path === '/api/public/client/me' && req.method === 'GET') {
    const url = new URL(req.url)
    const id = url.searchParams.get('id') ?? ''
    if (!(await validCancelToken(id, url.searchParams.get('t'), env, 'cliente'))) return fail('Entre de novo.', 403)
    const { state } = await store.current()
    const view = clientAreaView(state, id, new Date().toISOString())
    if (!view) return fail('Entre de novo.', 403)
    // Cada horário futuro leva o próprio link de cancelamento, o mesmo do e-mail.
    const upcoming = await Promise.all(view.upcoming.map(async (a) => ({ ...a, cancelT: await cancelToken(a.id, env) })))
    return json({ ...view, upcoming })
  }

  if (path === '/api/public/appointment' && req.method === 'GET') {
    const url = new URL(req.url)
    const id = url.searchParams.get('id') ?? ''
    if (!(await validCancelToken(id, url.searchParams.get('t'), env))) return fail('Link inválido.', 403)
    const { state } = await store.current()
    const a = state.appointments.find((x) => x.id === id)
    if (!a) return fail('Horário não encontrado.', 404)
    return json({
      start: a.start, status: a.status, shopName: state.settings.shopName, phone: state.settings.phone,
      barber: state.barbers.find((b) => b.id === a.barberId)?.name ?? '',
      services: a.serviceIds.map((s) => state.services.find((x) => x.id === s)?.name).filter(Boolean),
    })
  }

  if (path === '/api/public/appointment/cancel' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { id?: string; t?: string } | null
    if (!b?.id || !(await validCancelToken(b.id, b.t ?? null, env))) return fail('Link inválido.', 403)
    const { state } = await store.current()
    const a = state.appointments.find((x) => x.id === b.id)
    if (!a) return fail('Horário não encontrado.', 404)
    if (a.start <= new Date().toISOString()) return fail('Esse horário já passou.', 409)
    await store.execute(cancelAppointment, { id: a.id, reason: 'Cancelado pelo cliente no link' }, ctxFactory(CLIENT_LINK_ACTOR))
    deps.later(deliver(deps))
    return json({ ok: true })
  }

  if (path === '/api/public/club/subscribe' && req.method === 'POST') {
    const pay = asaas(env, deps.http)
    if (!pay.configured) return fail('A assinatura online ainda não está disponível. Fale com a barbearia.', 503)
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (
      !b || typeof b.name !== 'string' || typeof b.phone !== 'string' || typeof b.email !== 'string' || typeof b.planId !== 'string' || typeof b.birthDate !== 'string' ||
      b.birthDate.length > 10 || b.name.length > 100 || b.phone.length > 30 || b.email.length > 200
    ) {
      return fail('Dados inválidos.', 400)
    }
    const method = b.method === 'pix' ? 'pix' : 'card'
    const cpf = typeof b.cpf === 'string' ? b.cpf.replace(/\D/g, '') : ''
    if (method === 'pix' && !validCpf(cpf)) return fail('Informe um CPF válido.', 400)
    const started = await store.execute(startOnlineSubscription, {
      name: b.name, phone: b.phone, email: b.email, birthDate: b.birthDate, planId: b.planId, method,
    }, ctxFactory(PUBLIC_ACTOR))
    const { state } = await store.current()
    const now = new Date().toISOString()
    const description = `${state.settings.shopName} · ${started.planName}`
    try {
      if (method === 'card') {
        const checkout = await pay.createCheckout({
          subscriptionId: started.subscriptionId,
          name: description,
          amountCents: started.amountCents,
          firstDueDate: `${dateKey(now)} ${timeOf(now)}:00`,
          appUrl: env.APP_URL ?? '',
        })
        await store.execute(linkGateway, { subscriptionId: started.subscriptionId, checkoutId: checkout.id }, systemCtx)
        deps.later(deliver(deps))
        return json({ checkoutUrl: pay.checkoutUrl(checkout.id) })
      }
      const customer = await pay.customerFor({ name: b.name.trim(), cpf, email: started.email, phone: b.phone, externalReference: started.subscriptionId })
      const remote = await pay.createPixSubscription({
        customer, amountCents: started.regularCents, firstDueDate: dateKey(now), description, subscriptionId: started.subscriptionId,
      })
      const automatic = remote.pixAutomaticAuthorizationMode === 'OPTIONAL'
      await store.execute(linkGateway, { subscriptionId: started.subscriptionId, externalId: remote.id, pixAutomatic: automatic ? 'offered' : 'off' }, systemCtx)
      const firstPayment = async () => (await pay.subscriptionPayments(remote.id)).data
        .filter((p) => !PAID_STATUSES.includes(p.status))
        .sort((x, y) => (x.dueDate ?? '').localeCompare(y.dueDate ?? ''))[0]
      let first = await firstPayment()
      // O Asaas pode levar um instante para gerar a primeira cobrança.
      for (let i = 0; !first && i < 3; i++) {
        await new Promise((r) => setTimeout(r, 1000))
        first = await firstPayment()
      }
      if (!first) throw new Error('Asaas não gerou a primeira cobrança da assinatura no Pix.')
      // A assinatura fica no valor normal (é ele que o Pix Automático autoriza); só a 1ª cobrança tem o desconto.
      let charged = Math.round(first.value * 100)
      if (started.amountCents < charged) {
        try {
          await pay.updatePaymentValue(first.id, started.amountCents)
          charged = started.amountCents
        } catch (e) {
          console.error('Não foi possível aplicar o preço do 1º mês no Pix', e instanceof Error ? e.message : e)
        }
      }
      const qr = await pay.pixQrCode(first.id)
      deps.later(deliver(deps))
      return json({
        pix: { payload: qr.payload, image: qr.encodedImage, expiresAt: qr.expirationDate, automatic, amountCents: charged },
        status: { id: started.subscriptionId, t: await signedToken('clube', started.subscriptionId, env) },
      })
    } catch (e) {
      // Dado recusado pelo Asaas (CPF, e-mail): o cliente corrige e tenta de novo; a tentativa antiga sai.
      if (e instanceof AsaasError && e.status === 400) return fail(e.description, 400)
      throw e
    }
  }

  if (path === '/api/public/club/status' && req.method === 'GET') {
    const url = new URL(req.url)
    const id = url.searchParams.get('id') ?? ''
    if (!(await validCancelToken(id, url.searchParams.get('t'), env, 'clube'))) return fail('Link inválido.', 403)
    const { state } = await store.current()
    const sub = state.subscriptions.find((x) => x.id === id)
    if (!sub) return fail('Assinatura não encontrada.', 404)
    return json({ status: sub.status, pixAutomatic: sub.gateway?.pixAutomatic ?? null })
  }

  if (path === '/api/asaas/webhook' && req.method === 'POST') return asaasWebhook(req, deps)

  if (path === '/api/auth/setup' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { key?: string; email?: string; password?: string; name?: string } | null
    if (!env.TEST_KEY || b?.key !== env.TEST_KEY) return fail('Chave de instalação incorreta.', 403)
    if ((await db.staffCount()) > 0) return fail('O sistema já foi instalado.', 409)
    if (!b.email || !b.password || !b.name?.trim()) return fail('Preencha nome, e-mail e senha.', 400)
    // Os dados vêm antes da conta: se algo falhar aqui, dá para instalar de novo.
    const { state, version } = await store.current()
    if (version === 0) await store.seed(buildStarter(new Date().toISOString(), b.name.trim()))
    // Banco zerado mantendo os serviços: o dono entra na equipe para já aparecer na agenda.
    else if (!state.barbers.some((x) => x.active)) {
      await store.execute(upsertBarber, {
        name: b.name.trim(), email: '', phone: '', serviceBps: 5000, productBps: 1000, daysOff: [0], breakStart: null, breakEnd: null,
      }, systemCtx)
    }
    await db.setStaff({ email: b.email, password: b.password, role: 'owner', barberId: null, name: b.name.trim() })
    return login(b.email, b.password, deps)
  }

  // Esqueceu a senha do dono: quem instalou o sistema redefine com a chave de instalação.
  if (path === '/api/auth/reset' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { key?: string; email?: string; password?: string } | null
    if (!env.TEST_KEY || b?.key !== env.TEST_KEY) return fail('Chave de instalação incorreta.', 403)
    if (!b.email || !b.password) return fail('Informe e-mail e a nova senha.', 400)
    const current = await db.staffInfo(b.email)
    if (!current || current.role !== 'owner') return fail('Esse e-mail não é de uma conta de dono.', 404)
    await db.setStaff({ email: b.email, password: b.password, role: 'owner', barberId: null, name: current.name })
    return login(b.email, b.password, deps)
  }

  if (path === '/api/auth/login' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { email?: string; password?: string } | null
    if (!b?.email || !b.password) return fail('Informe e-mail e senha.', 400)
    return login(b.email, b.password, deps)
  }
  return null
}

/**
 * Aviso do Asaas. O corpo nunca é usado como verdade para dinheiro: o token é conferido
 * e a cobrança é buscada de novo na API do Asaas antes de qualquer gravação.
 */
async function asaasWebhook(req: Request, deps: Deps) {
  const { env, store } = deps
  const pay = asaas(env, deps.http)
  if (!pay.configured) return fail('Asaas não configurado.', 503)
  if (!validWebhookToken(req, env.ASAAS_WEBHOOK_TOKEN)) return fail('Token inválido.', 401)
  const body = (await req.json().catch(() => ({}))) as {
    event?: string
    payment?: { id?: string }
    subscription?: { id?: string }
    checkout?: { id?: string }
    authorization?: { id?: string; subscriptionId?: string | null }
    paymentInstruction?: { id?: string; authorization?: { id?: string } }
  }
  const event = body.event ?? ''
  const PIX_AUTH: Record<string, 'offered' | 'active' | 'off'> = {
    PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED: 'offered',
    PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED: 'active',
    PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED: 'off',
    PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED: 'off',
    PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED: 'off',
  }

  try {
    if ((event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') && body.payment?.id) {
      const payment = await pay.getPayment(body.payment.id)
      if (PAID_STATUSES.includes(payment.status) && payment.subscription) {
        const sub = await pay.getSubscription(payment.subscription)
        const result = await store.execute(recordGatewayPayment, {
          externalId: sub.id,
          checkoutId: sub.checkoutSession ?? null,
          subscriptionId: sub.externalReference ?? payment.externalReference ?? null,
          paymentId: payment.id,
          amountCents: Math.round(payment.value * 100),
          // Taxa real que o Asaas descontou: é ela que entra no caixa e no DRE.
          feeCents: typeof payment.netValue === 'number' ? Math.round((payment.value - payment.netValue) * 100) : null,
        }, systemCtx)
        if (result === 'activated') await raiseAfterFirstMonth(sub, deps)
        deps.later(deliver(deps))
      }
    } else if ((event === 'PAYMENT_REFUNDED' || event === 'PAYMENT_CHARGEBACK_REQUESTED') && body.payment?.id) {
      const payment = await pay.getPayment(body.payment.id)
      if (payment.status === 'REFUNDED' || event === 'PAYMENT_CHARGEBACK_REQUESTED') {
        await store.execute(recordGatewayRefund, { paymentId: payment.id }, systemCtx)
        deps.later(deliver(deps))
      }
    } else if ((event === 'SUBSCRIPTION_DELETED' || event === 'SUBSCRIPTION_INACTIVATED') && body.subscription?.id) {
      const sub = await pay.getSubscription(body.subscription.id).catch(() => null)
      if (!sub || sub.deleted || sub.status !== 'ACTIVE') {
        await store.execute(syncGatewayStatus, {
          externalId: body.subscription.id, checkoutId: sub?.checkoutSession ?? null, subscriptionId: sub?.externalReference ?? null, status: 'cancelled',
        }, systemCtx)
      }
    } else if (PIX_AUTH[event] && body.authorization?.id) {
      // Não move dinheiro: só mostra se o débito automático está ligado. O token do aviso já foi conferido.
      await store.execute(syncPixAuthorization, {
        externalId: body.authorization.subscriptionId ?? null, authorizationId: body.authorization.id, status: PIX_AUTH[event],
      }, systemCtx)
      deps.later(deliver(deps))
    } else if (event === 'PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED' && body.paymentInstruction?.id && body.paymentInstruction.authorization?.id) {
      await store.execute(recordPixRefused, { authorizationId: body.paymentInstruction.authorization.id, instructionId: body.paymentInstruction.id }, systemCtx)
      deps.later(deliver(deps))
    } else if ((event === 'CHECKOUT_EXPIRED' || event === 'CHECKOUT_CANCELED') && body.checkout?.id) {
      // Só afeta quem ainda não pagou: assinatura ativa não é cancelada por esse aviso.
      await store.execute(syncGatewayStatus, { checkoutId: body.checkout.id, status: 'cancelled' }, systemCtx)
    }
  } catch (e) {
    // Regra recusada não deve ser reenviada para sempre: o Asaas pausa a fila depois de 15 falhas.
    if (e instanceof DomainError) {
      console.error('Aviso do Asaas recusado', event, e.message)
      return json({ ok: true })
    }
    throw e
  }
  return json({ ok: true })
}

/**
 * Cartão com preço do 1º mês: o checkout cria a assinatura com o valor promocional.
 * Depois do 1º pagamento, as próximas cobranças passam para o valor normal do plano.
 */
async function raiseAfterFirstMonth(remote: { id: string; value?: number }, deps: Deps) {
  const { state } = await deps.store.current()
  const sub = state.subscriptions.find((x) => x.gateway?.externalId === remote.id)
  const plan = sub && state.plans.find((p) => p.id === sub.planId)
  if (!sub || !plan || sub.gateway?.method === 'pix' || typeof remote.value !== 'number') return
  if (Math.round(remote.value * 100) >= plan.priceCents) return
  try {
    await asaas(deps.env, deps.http).updateSubscriptionValue(remote.id, plan.priceCents)
  } catch (e) {
    console.error('Não foi possível subir a assinatura para o valor normal', remote.id, e instanceof Error ? e.message : e)
    const client = state.clients.find((c) => c.id === sub.clientId)
    await deps.store.execute(warnTeam, {
      subject: 'Ajuste no Asaas',
      body: `Atualize no Asaas o valor da assinatura de ${client?.name ?? 'um assinante'} para ${formatBRL(plan.priceCents)} a partir do 2º mês.`,
      dedupeKey: `raise:${sub.id}`,
    }, systemCtx)
  }
}

async function changePassword(req: Request, email: string, actor: Actor, deps: Deps) {
  const b = (await req.json().catch(() => null)) as { current?: string; next?: string } | null
  if (!b?.current || !b.next) return fail('Informe a senha atual e a nova.', 400)
  const staff = await deps.db.login(email, b.current)
  if (staff?.locked) return fail('Muitas tentativas. Aguarde 15 minutos.', 429)
  if (!staff?.role) return fail('Senha atual incorreta.', 403)
  await deps.db.setStaff({ email, password: b.next, role: staff.role, barberId: staff.barberId ?? null, name: staff.name ?? actor.name })
  return json({ ok: true })
}

async function login(email: string, password: string, { db, env }: Deps) {
  const staff = await db.login(email, password)
  if (staff?.locked) return fail('Muitas tentativas. Aguarde 15 minutos.', 429)
  if (!staff?.role) return fail('E-mail ou senha incorretos.', 401)
  const actor: Actor = { role: staff.role, barberId: staff.barberId ?? null, name: staff.name ?? '' }
  return json({ token: await createSession(actor, staff.email ?? email, env.SESSION_SECRET as string), actor })
}

async function privateRoutes(path: string, req: Request, actor: Actor, deps: Deps): Promise<Response> {
  const { env, store, db, sendEmail, http = fetch } = deps

  if (path === '/api/log' && req.method === 'POST') {
    return receiveLog(req, db)
  }

  if (path === '/api/products/lookup' && req.method === 'GET') {
    const gtin = new URL(req.url).searchParams.get('gtin') ?? ''
    if (!validGtin(gtin)) return fail('Código de barras inválido.', 400)
    // Espaço ou quebra de linha colados junto com o token fazem a Cosmos recusar.
    const token = env.COSMOS_TOKEN?.trim()
    if (!token) return json({ found: false, reason: 'not_configured' })
    try {
      const res = await http(`https://api.cosmos.bluesoft.com.br/gtins/${gtin}.json`, {
        // User-Agent pedido pela documentação da Cosmos.
        headers: { 'X-Cosmos-Token': token, 'User-Agent': 'Cosmos-API-Request', 'Content-Type': 'application/json' },
      })
      // Registro sem o token, para descobrir por que uma busca voltou vazia.
      console.log('Cosmos', gtin, res.status)
      if (res.status === 404) return json({ found: false })
      if (res.status === 401 || res.status === 403) return json({ found: false, reason: 'token', status: res.status })
      if (res.status === 429) return json({ found: false, reason: 'limit', status: res.status })
      if (!res.ok) return json({ found: false, reason: 'unavailable', status: res.status })
      const data = await res.json() as { description?: unknown; brand?: { name?: unknown } | null; thumbnail?: unknown }
      return json({ found: true, name: typeof data.description === 'string' ? data.description : '', brand: typeof data.brand?.name === 'string' ? data.brand.name : '', imageUrl: typeof data.thumbnail === 'string' ? data.thumbnail : null })
    } catch {
      return json({ found: false, reason: 'unavailable' })
    }
  }

  if (path === '/api/sync' && req.method === 'GET') {
    const since = Number(new URL(req.url).searchParams.get('since') ?? 0)
    const { version, changes } = await syncChanges(store, db, since)
    return json({ version, epoch: await databaseEpoch(env), changes: viewFor(actor, changes) })
  }

  if (path === '/api/command' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { name?: string; input?: unknown; ids?: unknown } | null
    const cmd = b?.name ? Object.hasOwn(COMMANDS, b.name) && COMMANDS[b.name] : null
    if (!cmd) return fail('Comando desconhecido.', 400)
    const ids = Array.isArray(b?.ids) ? b.ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)) : []
    await store.execute(cmd, b?.input, ctxFactory(actor, ids))
    deps.later(deliver(deps))
    if (b?.name === 'cancelSubscription') {
      const { state } = await store.current()
      const sub = state.subscriptions.find((x) => x.id === (b.input as { id?: string })?.id)
      const externalId = sub?.gateway?.externalId
      // O mês pago continua valendo no app; no Asaas a recorrência para já.
      if (externalId && !sub?.gateway?.remoteClosed) {
        await asaas(env, deps.http).deleteSubscription(externalId)
        await store.execute(markRemoteClosed, { subscriptionId: sub.id }, systemCtx)
      }
    }
    return json({ ok: true })
  }

  if (actor.role !== 'owner') return fail('Somente o dono pode fazer isso.', 403)

  if (path === '/api/staff' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { email?: string; password?: string; barberId?: string; name?: string } | null
    if (!b?.email || !b.password || !b.barberId || !b.name) return fail('Dados incompletos.', 400)
    await db.setStaff({ email: b.email, password: b.password, role: 'barber', barberId: b.barberId, name: b.name })
    return json({ ok: true })
  }

  if (path === '/api/client-access/remove' && req.method === 'POST') {
    const b = (await req.json().catch(() => null)) as { clientId?: unknown } | null
    if (typeof b?.clientId !== 'string') return fail('Dados inválidos.', 400)
    return json({ removed: await db.clientRemove(b.clientId) })
  }

  if (path === '/api/status' && req.method === 'GET') {
    return json({
      email: Boolean(env.GMAIL_USER && env.GMAIL_APP_PASSWORD),
      push: Boolean(env.ONESIGNAL_APP_ID && env.ONESIGNAL_REST_API_KEY),
      // Endereço que aparece como remetente (não é segredo; a senha de app é).
      sender: mailSettings(env).from.email || null,
    })
  }

  if (path === '/api/notify' && req.method === 'POST') {
    const n = parseNotification(await req.json().catch(() => null))
    if (!n) return fail('Mensagem inválida.', 400)
    try {
      await (n.channel === 'email' ? sendEmail(env, n) : sendPush(env, n, http))
      console.log('Teste de envio', n.channel, 'ok')
      return json({ ok: true })
    } catch (e) {
      console.error('Teste de envio', n.channel, 'falhou', describeError(e).message)
      return json({ error: describeError(e) }, 502)
    }
  }
  return fail('Não encontrado.', 404)
}

/** Identidade do banco: muda quando o servidor passa a usar outro banco, como na migração de conta. */
async function databaseEpoch(env: Env) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.SUPABASE_URL}|${env.STORE_SECRET}`))
  return [...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** O aparelho pede "o que mudou desde a versão X". */
async function syncChanges(store: ServerStore, db: Database, since: number): Promise<{ version: number; changes: Change[] }> {
  const { version, changes } = await db.pull(since)
  await store.current()
  return { version, changes }
}

export async function handleApi(req: Request, deps: Deps): Promise<Response> {
  const path = new URL(req.url).pathname
  try {
    const open = await publicRoutes(path, req, deps)
    if (open) return open
    const token = req.headers.get('authorization')?.replace(/^Bearer /, '')
    const session = await readSession(token, deps.env.SESSION_SECRET as string)
    if (!session) return fail('Sessão expirada. Entre de novo.', 401)
    const { email, ...actor } = session
    // Login apagado perde o acesso na hora, mesmo com a sessão de 30 dias ainda válida.
    if (!(await deps.db.staffInfo(email))) return fail('Acesso removido. Entre de novo.', 401)
    // Barbeiro desativado perde o acesso na hora, mesmo com a sessão de 30 dias ainda válida.
    if (actor.role === 'barber') {
      const { state } = await deps.store.current()
      if (!state.barbers.some((b) => b.id === actor.barberId && b.active)) return fail('Acesso desativado. Fale com o dono.', 401)
    }
    if (path === '/api/auth/password' && req.method === 'POST') return changePassword(req, email, actor, deps)
    return await privateRoutes(path, req, actor, deps)
  } catch (e) {
    if (e instanceof DomainError) return json({ error: { code: e.code, message: e.message } }, 422)
    console.error(e)
    return fail('Erro no servidor. Nada foi salvo.', 500)
  }
}

