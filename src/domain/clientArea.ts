// Área do cliente no app instalado: só os dados da própria pessoa, nunca de outros clientes.
import { isValidEmail, normalizePhone } from './agenda'
import { validBirthDate } from './clients'
import { audit, type Command } from './engine'
import { fail } from './errors'
import { enqueue, welcomeMessage } from './messages'
import { birthdayGiftFor } from './sales'
import { firstMonthPrice, planDaysLabel } from './subscriptions'
import { dateKey } from './time'
import type { Cents, DbState, ID, ISO } from './types'

export interface ClientAreaVisit {
  id: ID
  start: ISO
  barber: string
  services: string[]
}

export interface ClientArea {
  name: string
  phone: string
  email: string
  shopName: string
  shopPhone: string
  address: string
  rewards: number
  stamps: number
  stampsRequired: number
  birthdayGiftToday: boolean
  upcoming: ClientAreaVisit[]
  history: ClientAreaVisit[]
  subscription: null | {
    id: ID
    planName: string
    status: 'pending' | 'active' | 'past_due' | 'cancelled'
    priceCents: Cents
    periodEnd: string
    days: string | null
    usedVisits: number
    visitsPerCycle: number | null
    benefits: string[]
  }
  /** Menor preço de entrada do clube, para convidar quem ainda não assina. */
  clubFromCents: Cents | null
}

/**
 * Cliente criando a própria conta. O e-mail não é confirmado, então quem já tem cadastro precisa
 * acertar um dado dele: sem isso, saber o celular de alguém bastaria para ver os horários da pessoa.
 */
export const registerClient: Command<{ name: string; phone: string; email: string; birthDate: string }, ID> = (d, i, ctx) => {
  const phone = normalizePhone(i.phone)
  const email = i.email.trim().toLowerCase()
  if (i.name.trim().length < 2) fail('bad_name', 'Informe seu nome.')
  if (phone.length < 10 || phone.length > 11) fail('bad_phone', 'Informe um celular com DDD.')
  if (!isValidEmail(email)) fail('bad_email', 'Informe um e-mail válido.')
  if (!validBirthDate(i.birthDate, dateKey(ctx.now))) fail('bad_birthday', 'Informe sua data de nascimento.')
  const birthday = i.birthDate.slice(5)
  const existing = d.clients.find((c) => c.phone === phone)
  if (!existing) {
    const client = { id: ctx.id(), name: i.name.trim(), phone, email, birthDate: i.birthDate, birthday, notes: '', marketingOptIn: false, stamps: 0, rewards: 0, createdAt: ctx.now }
    d.clients.push(client)
    enqueue(d, ctx, welcomeMessage(client))
    audit(d, ctx, 'cliente.conta', client.id)
    return client.id
  }
  const matches = existing.birthDate ? existing.birthDate === i.birthDate
    : (!existing.birthday || existing.birthday === birthday) && (!existing.email || existing.email.toLowerCase() === email)
  if (!matches) fail('mismatch', 'Esse celular já tem cadastro com outros dados. Confira o e-mail e a data de nascimento ou fale com a barbearia.')
  if (!existing.email) existing.email = email
  if (!existing.birthDate) existing.birthDate = i.birthDate
  existing.birthday = birthday
  audit(d, ctx, 'cliente.conta', existing.id)
  return existing.id
}

export function clientAreaView(s: DbState, clientId: ID, now: ISO): ClientArea | null {
  const c = s.clients.find((x) => x.id === clientId)
  if (!c) return null
  const visit = (a: DbState['appointments'][number]): ClientAreaVisit => ({
    id: a.id,
    start: a.start,
    barber: s.barbers.find((b) => b.id === a.barberId)?.name ?? '',
    services: a.serviceIds.map((id) => s.services.find((x) => x.id === id)?.name ?? '').filter(Boolean),
  })
  const mine = s.appointments.filter((a) => a.clientId === clientId)
  const upcoming = mine
    .filter((a) => a.end > now && (a.status === 'scheduled' || a.status === 'confirmed' || a.status === 'in_progress'))
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(visit)
  const history = mine
    .filter((a) => a.status === 'completed')
    .sort((a, b) => b.start.localeCompare(a.start))
    .slice(0, 10)
    .map(visit)
  // Assinatura mais relevante: a ativa; senão a mais recente que não foi cancelada.
  const subs = s.subscriptions.filter((x) => x.clientId === clientId).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const sub = subs.find((x) => x.status === 'active') ?? subs.find((x) => x.status !== 'cancelled') ?? null
  const plan = sub ? s.plans.find((p) => p.id === sub.planId) : undefined
  const active = s.plans.filter((p) => p.active)
  return {
    name: c.name,
    phone: c.phone,
    email: c.email,
    shopName: s.settings.shopName,
    shopPhone: s.settings.phone,
    address: s.settings.address,
    rewards: c.rewards,
    stamps: c.stamps,
    stampsRequired: s.settings.loyaltyStampsRequired,
    birthdayGiftToday: !!birthdayGiftFor(s, clientId, dateKey(now)),
    upcoming,
    history,
    subscription: sub && plan ? {
      id: sub.id,
      planName: plan.name,
      status: sub.status,
      priceCents: plan.priceCents,
      periodEnd: sub.periodEnd,
      days: planDaysLabel(plan),
      usedVisits: sub.usedVisits,
      visitsPerCycle: plan.visitsPerCycle,
      benefits: plan.benefits,
    } : null,
    clubFromCents: active.length ? Math.min(...active.map(firstMonthPrice)) : null,
  }
}
