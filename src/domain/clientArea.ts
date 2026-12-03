// Área do cliente no app instalado: só os dados da própria pessoa, nunca de outros clientes.
import { normalizePhone } from './agenda'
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

/** Cliente pelo celular e data de nascimento (o que ele já informou ao agendar). */
export function findClientForLogin(s: DbState, phone: string, birthDate: string): ID | null {
  const p = normalizePhone(phone)
  if (p.length < 10 || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null
  return s.clients.find((c) => c.phone === p && c.birthDate === birthDate)?.id ?? null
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
