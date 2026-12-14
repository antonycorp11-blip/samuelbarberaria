import { describe, expect, it } from 'vitest'
import { upsertService } from '../src/domain/catalog'
import { checkout, refundSale } from '../src/domain/sales'
import { publicView } from '../worker/api'
import { assertInvariants, setup } from './helpers'

const sellCut = (ctx: ReturnType<typeof setup>, barberId = ctx.ana) =>
  ctx.w.do(checkout, {
    clientId: ctx.joao, barberId,
    items: [{ kind: 'service', refId: ctx.cut, qty: 1 }],
    payments: [{ method: 'pix', amountCents: 5000 }],
  })

const serviceCommissions = (ctx: ReturnType<typeof setup>) =>
  ctx.w.state.commissions.filter((c) => c.kind === 'service').map((c) => c.amountCents)

describe('comissão por serviço', () => {
  it('sem comissão própria vale a do barbeiro', () => {
    const ctx = setup()
    sellCut(ctx)
    sellCut(ctx, ctx.beto)
    expect(serviceCommissions(ctx)).toEqual([2500, 2000])
  })

  it('porcentagem própria do serviço vale para qualquer barbeiro', () => {
    const ctx = setup()
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 6000 })
    sellCut(ctx)
    sellCut(ctx, ctx.beto)
    expect(serviceCommissions(ctx)).toEqual([3000, 3000])
    expect(assertInvariants(ctx.w.state)).toEqual([])
  })

  it('não mexe em comissões de vendas antigas e o estorno devolve o valor original', () => {
    const ctx = setup()
    const sale = sellCut(ctx)
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 7000 })
    ctx.w.do(refundSale, { saleId: sale.id, reason: 'teste' })
    const amounts = ctx.w.state.commissions.map((c) => c.amountCents)
    expect(amounts).toEqual([2500, -2500])
  })

  it('editar sem o campo mantém; null volta para o padrão', () => {
    const ctx = setup()
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 6000 })
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte degradê', priceCents: 5000, durationMin: 30 })
    expect(ctx.w.state.services.find((s) => s.id === ctx.cut)?.commissionBps).toBe(6000)
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte degradê', priceCents: 5000, durationMin: 30, commissionBps: null })
    sellCut(ctx)
    expect(serviceCommissions(ctx)).toEqual([2500])
  })

  it('recusa porcentagem fora de 0% a 100%', () => {
    const ctx = setup()
    expect(() => ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 12000 })).toThrow(/100%/)
    expect(() => ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: -1 })).toThrow(/100%/)
  })

  it('a página pública não mostra a comissão', () => {
    const ctx = setup()
    ctx.w.do(upsertService, { id: ctx.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 6000 })
    const view = publicView(ctx.w.state, '2026-12-14T12:00:00.000Z')
    expect(view.services.every((s) => s.commissionBps == null)).toBe(true)
  })
})
