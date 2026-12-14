import { audit, must, requireOwner, type Command } from './engine'
import { fail } from './errors'
import type { Bps, Cents, ID, Settings } from './types'

export const upsertService: Command<
  { id?: ID; name: string; priceCents: Cents; durationMin: number; active?: boolean; commissionBps?: Bps | null },
  ID
> = (d, i, ctx) => {
  requireOwner(ctx)
  if (!i.name.trim()) fail('bad_name', 'Informe o nome do serviço.')
  if (i.priceCents < 0) fail('bad_price', 'Preço inválido.')
  if (i.durationMin <= 0 || i.durationMin % 5 !== 0) fail('bad_duration', 'A duração deve ser múltipla de 5 minutos.')
  const bps = i.commissionBps ?? null
  if (bps !== null && (!Number.isInteger(bps) || bps < 0 || bps > 10000)) fail('bad_commission', 'A comissão deve ficar entre 0% e 100%.')
  const current = i.id ? must(d.services.find((x) => x.id === i.id), 'Serviço') : null
  if (current) {
    current.name = i.name.trim()
    current.priceCents = i.priceCents
    current.durationMin = i.durationMin
    current.active = i.active ?? current.active
    // Sem o campo, mantém a comissão que já estava; null volta para a do barbeiro.
    if (i.commissionBps !== undefined) current.commissionBps = bps
    audit(d, ctx, 'servico.editar', current.id, bps !== null ? `comissao=${bps}` : undefined)
    return current.id
  }
  const id = ctx.id()
  d.services.push({ id, name: i.name.trim(), priceCents: i.priceCents, durationMin: i.durationMin, active: true, commissionBps: bps })
  return id
}

export const updateSettings: Command<Partial<Settings>> = (d, i, ctx) => {
  requireOwner(ctx)
  const next = { ...d.settings, ...i }
  if (next.loyaltyStampsRequired < 1) fail('bad_value', 'O cartão fidelidade precisa de ao menos 1 selo.')
  if (next.slotMinutes < 5) fail('bad_value', 'O intervalo mínimo da agenda é 5 minutos.')
  if (next.subscriptionCommissionBps < 0 || next.subscriptionCommissionBps > 10000) fail('bad_value', 'Comissão inválida.')
  if ((next.pixKey?.length ?? 0) > 77) fail('bad_value', 'Chave Pix muito longa.')
  if ((next.pixCity?.length ?? 0) > 40) fail('bad_value', 'Cidade muito longa.')
  if (next.asaasFees) {
    const f = next.asaasFees
    const ints = [f.cardFixedCents, f.cardBps, f.pixCents, f.anticipationMonthlyBps, f.cardDays]
    if (ints.some((v) => !Number.isInteger(v) || v < 0) || f.cardBps > 10000 || f.anticipationMonthlyBps > 10000 || f.cardDays > 120) {
      fail('bad_value', 'Taxa do Asaas inválida.')
    }
  }
  for (const h of next.hours) {
    if (h && h.close <= h.open) fail('bad_hours', 'O fechamento precisa ser depois da abertura.')
  }
  d.settings = next
  audit(d, ctx, 'config.editar', null)
}
