import { audit, base, must, requireOwner, type Command } from './engine'
import { fail } from './errors'
import { dateKey } from './time'
import type { Barber, Bps, Cents, Commission, DateKey, DbState, ID, ISO, PaymentMethod, Payout, SaleItem } from './types'

const validBps = (n: Bps) => Number.isInteger(n) && n >= 0 && n <= 10000

export const upsertBarber: Command<Omit<Barber, 'id' | 'active'> & { id?: ID; active?: boolean }, ID> = (d, i, ctx) => {
  requireOwner(ctx)
  if (!i.name.trim()) fail('bad_name', 'Informe o nome.')
  if (!validBps(i.serviceBps) || !validBps(i.productBps)) fail('bad_bps', 'Comissão deve ficar entre 0% e 100%.')
  if (Boolean(i.breakStart) !== Boolean(i.breakEnd)) fail('bad_break', 'Informe início e fim do intervalo.')
  if (i.breakStart && i.breakEnd && i.breakEnd <= i.breakStart) fail('bad_break', 'O intervalo precisa terminar depois de começar.')
  const current = i.id ? must(d.barbers.find((b) => b.id === i.id), 'Profissional') : null
  if (current) {
    if (i.active === false && current.active) {
      const future = base(d).appointments.some(
        (a) => a.barberId === current.id && ['scheduled', 'confirmed'].includes(a.status) && a.start > ctx.now,
      )
      if (future) fail('has_future', 'Remarque os atendimentos futuros antes de desativar.')
    }
    Object.assign(current, { ...i, name: i.name.trim(), active: i.active ?? current.active })
    audit(d, ctx, 'equipe.editar', current.id)
    return current.id
  }
  const id = ctx.id()
  d.barbers.push({ ...i, id, name: i.name.trim(), active: true })
  audit(d, ctx, 'equipe.criar', id)
  return id
}

export function commissionBalance(s: DbState, barberId: ID) {
  const list = s.commissions.filter((c) => c.barberId === barberId)
  const sum = (status: 'pending' | 'paid') =>
    list.filter((c) => c.status === status).reduce((t, c) => t + c.amountCents, 0)
  return { pendingCents: sum('pending'), paidCents: sum('paid') }
}

export interface StatementRow {
  id: ID
  at: ISO
  kind: Commission['kind']
  title: string
  qty: number
  client: string | null
  /** Valor sobre o qual a comissão foi calculada. */
  baseCents: Cents
  /** null quando a comissão é um valor fixo ou não houve comissão. */
  bps: Bps | null
  commissionCents: Cents
  coverage: SaleItem['coverage']
  refunded: boolean
}

/**
 * Descritivo do barbeiro no período: cada serviço e produto com a comissão que gerou, inclusive
 * os que não geraram (plano), mais clube e estornos. A soma das linhas é a comissão do período.
 */
export function commissionStatement(s: DbState, barberId: ID, from: DateKey, to: DateKey) {
  const inRange = (iso: ISO) => dateKey(iso) >= from && dateKey(iso) <= to
  const clientName = (id: ID | null | undefined) => s.clients.find((c) => c.id === id)?.name ?? null
  const commissions = s.commissions.filter((c) => c.barberId === barberId && inRange(c.at))
  const left = new Set(commissions)
  const rows: StatementRow[] = []

  for (const sale of s.sales) {
    if (!inRange(sale.at)) continue
    const items = sale.items.filter((it) => it.barberId === barberId)
    if (items.length === 0) continue
    const own = commissions.filter((c) => c.saleId === sale.id && c.kind !== 'reversal')
    for (const it of items) {
      const baseCents = it.coverage === 'reward' || it.coverage === 'gift' ? it.grossCents : it.netCents
      const c = own.find((x) => x.saleItemId === it.id)
        ?? own.find((x) => !x.saleItemId && left.has(x) && x.kind === it.kind && x.baseCents === baseCents)
      if (c) left.delete(c)
      rows.push({
        id: it.id, at: sale.at, kind: it.kind, title: it.name, qty: it.qty, client: clientName(sale.clientId), baseCents,
        bps: c?.bps || null, commissionCents: c?.amountCents ?? 0, coverage: it.coverage, refunded: sale.status === 'refunded',
      })
    }
  }

  const LABEL = { service: 'Serviço', product: 'Produto', subscription: 'Comissão do clube', reversal: 'Estorno de comissão' }
  for (const c of left) {
    const charge = c.chargeId ? s.charges.find((x) => x.id === c.chargeId) : undefined
    const clientId = charge
      ? s.subscriptions.find((x) => x.id === charge.subscriptionId)?.clientId
      : s.sales.find((x) => x.id === c.saleId)?.clientId
    rows.push({
      id: c.id, at: c.at, kind: c.kind, title: LABEL[c.kind], qty: 1, client: clientName(clientId), baseCents: c.baseCents,
      bps: c.bps || null, commissionCents: c.amountCents, coverage: null, refunded: false,
    })
  }
  rows.sort((a, b) => b.at.localeCompare(a.at))

  const groups = new Map<string, { title: string; kind: Commission['kind']; qty: number; commissionCents: Cents }>()
  for (const r of rows) {
    const key = `${r.kind}:${r.title}`
    const g = groups.get(key) ?? { title: r.title, kind: r.kind, qty: 0, commissionCents: 0 }
    g.qty += r.qty
    g.commissionCents += r.commissionCents
    groups.set(key, g)
  }
  return {
    rows,
    summary: [...groups.values()].sort((a, b) => b.commissionCents - a.commissionCents || b.qty - a.qty),
    totalCents: rows.reduce((t, r) => t + r.commissionCents, 0),
    /** Quanto do período ainda não foi pago. */
    pendingCents: commissions.filter((c) => c.status === 'pending').reduce((t, c) => t + c.amountCents, 0),
  }
}

/** Saldo pendente até a data: exatamente o que `payCommissions` paga com o mesmo `upTo`. */
export function pendingUpTo(s: DbState, barberId: ID, upTo?: DateKey): Cents {
  return s.commissions
    .filter((c) => c.barberId === barberId && c.status === 'pending' && (!upTo || dateKey(c.at) <= upTo))
    .reduce((t, c) => t + c.amountCents, 0)
}

/** Paga tudo o que está pendente até a data. Estornos pendentes já abatem aqui. */
export const payCommissions: Command<{ barberId: ID; method: PaymentMethod; upTo?: DateKey }, Payout> = (d, i, ctx) => {
  requireOwner(ctx)
  const barber = must(base(d).barbers.find((b) => b.id === i.barberId), 'Profissional')
  const pending = d.commissions.filter(
    (c) => c.barberId === i.barberId && c.status === 'pending' && (!i.upTo || dateKey(c.at) <= i.upTo),
  )
  const amountCents = pending.reduce((t, c) => t + c.amountCents, 0)
  if (amountCents <= 0) fail('nothing_to_pay', 'Não há saldo de comissão a pagar.')
  const payout: Payout = { id: ctx.id(), barberId: i.barberId, amountCents, method: i.method, at: ctx.now }
  d.payouts.push(payout)
  for (const c of pending) {
    c.status = 'paid'
    c.payoutId = payout.id
  }
  d.transactions.push({
    id: ctx.id(), type: 'out', category: 'comissao', amountCents, method: i.method, at: ctx.now,
    description: `Comissão: ${barber.name}`, saleId: null, reversalOf: null, reversed: false,
  })
  audit(d, ctx, 'comissao.pagar', payout.id, `valor=${amountCents}`)
  return payout
}
