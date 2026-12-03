import { describe, expect, it } from 'vitest'
import { checkout, refundSale } from '../src/domain/sales'
import { upsertProduct } from '../src/domain/stock'
import { assertInvariants, setup } from './helpers'

const sell = (ctx: ReturnType<typeof setup>, qty: number) =>
  ctx.w.do(checkout, {
    clientId: ctx.joao, barberId: ctx.ana,
    items: [{ kind: 'product', refId: ctx.pomade, qty }],
    payments: [{ method: 'pix', amountCents: 4000 * qty }],
  })

const productCommissions = (ctx: ReturnType<typeof setup>) =>
  ctx.w.state.commissions.filter((c) => c.kind === 'product').map((c) => c.amountCents)

describe('comissão por produto', () => {
  it('sem comissão própria vale a do barbeiro', () => {
    const ctx = setup()
    sell(ctx, 1)
    expect(productCommissions(ctx)).toEqual([400])
  })

  it('porcentagem própria do produto', () => {
    const ctx = setup()
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionBps: 2500 })
    sell(ctx, 1)
    expect(productCommissions(ctx)).toEqual([1000])
  })

  it('valor fixo por unidade', () => {
    const ctx = setup()
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionCents: 500 })
    sell(ctx, 2)
    expect(productCommissions(ctx)).toEqual([1000])
    expect(assertInvariants(ctx.w.state)).toEqual([])
  })

  it('valor fixo nunca passa do vendido', () => {
    const ctx = setup()
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionCents: 9000 })
    sell(ctx, 1)
    expect(productCommissions(ctx)).toEqual([4000])
  })

  it('não aceita porcentagem e valor fixo juntos', () => {
    const ctx = setup()
    expect(() => ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionBps: 1000, commissionCents: 500 }))
      .toThrow(/não os dois/)
    expect(() => ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionBps: 12000 })).toThrow(/100%/)
  })

  it('voltar para o padrão limpa a comissão própria; editar sem os campos mantém', () => {
    const ctx = setup()
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionCents: 500 })
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada X', salePriceCents: 4000, minQty: 2 })
    expect(ctx.w.state.products[0]?.commissionCents).toBe(500)
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada X', salePriceCents: 4000, minQty: 2, commissionBps: null, commissionCents: null })
    sell(ctx, 1)
    expect(productCommissions(ctx)).toEqual([400])
  })

  it('estorno devolve a comissão do produto', () => {
    const ctx = setup()
    ctx.w.do(upsertProduct, { id: ctx.pomade, name: 'Pomada', salePriceCents: 4000, minQty: 2, commissionCents: 500 })
    const sale = sell(ctx, 2)
    ctx.w.do(refundSale, { saleId: sale.id, reason: 'Devolução' })
    expect(ctx.w.state.commissions.reduce((t, c) => t + c.amountCents, 0)).toBe(0)
  })
})
