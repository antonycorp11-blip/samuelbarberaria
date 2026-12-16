import { describe, expect, it } from 'vitest'
import { upsertService } from '../src/domain/catalog'
import { checkout, refundSale } from '../src/domain/sales'
import { commissionBalance, commissionStatement, payCommissions, pendingUpTo } from '../src/domain/team'
import { periodLabel, periodOf, shiftPeriod, switchPeriod } from '../src/domain/time'
import { staffInvite } from '../src/domain/whatsapp'
import { assertInvariants, setup } from './helpers'

type W = ReturnType<typeof setup>
const sell = (c: W, refIds: string[], total: number) =>
  c.w.do(checkout, {
    clientId: c.joao, barberId: c.ana, items: refIds.map((refId) => ({ kind: 'service' as const, refId, qty: 1 })),
    payments: [{ method: 'pix', amountCents: total }],
  })
// 02/03/2026 é segunda.
const WEEK = ['2026-03-02', '2026-03-08'] as const
const NEXT = ['2026-03-09', '2026-03-15'] as const

describe('períodos', () => {
  it('semana vai de segunda a domingo, inclusive atravessando o mês', () => {
    expect(periodOf({ mode: 'week', anchor: '2026-03-08' })).toEqual({ from: '2026-03-02', to: '2026-03-08' })
    expect(periodOf({ mode: 'week', anchor: '2026-03-01' })).toEqual({ from: '2026-02-23', to: '2026-03-01' })
    expect(periodLabel({ mode: 'week', anchor: '2026-03-01' })).toBe('23 fev a 1 mar')
    expect(periodLabel({ mode: 'week', anchor: '2026-03-04' })).toBe('2 a 8 mar')
  })
  it('avança, volta e troca sem se perder', () => {
    const month = { mode: 'month' as const, anchor: '2026-03-15' }
    expect(periodOf(shiftPeriod(month, -1))).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodOf(shiftPeriod(month, 1)).from).toBe('2026-04-01')
    expect(switchPeriod({ mode: 'month', anchor: '2026-03-01' }, 'week', '2026-03-20').anchor).toBe('2026-03-20')
    expect(switchPeriod({ mode: 'month', anchor: '2026-02-28' }, 'week', '2026-03-20').anchor).toBe('2026-02-28')
  })
})

describe('descritivo do barbeiro', () => {
  it('mostra serviço, cliente e comissão, e separa por semana', () => {
    const c = setup()
    sell(c, [c.cut, c.beard], 8333)
    c.w.now = '2026-03-09T13:00:00.000Z'
    sell(c, [c.cut], 5000)
    const first = commissionStatement(c.w.state, c.ana, ...WEEK)
    expect(first.rows.map((r) => [r.title, r.client, r.bps, r.commissionCents])).toEqual([
      ['Corte', 'João Silva', 5000, 2500], ['Barba', 'João Silva', 5000, 1667],
    ])
    expect(first.totalCents).toBe(4167)
    expect(commissionStatement(c.w.state, c.ana, ...NEXT).totalCents).toBe(2500)
    expect(commissionStatement(c.w.state, c.beto, ...WEEK).rows).toEqual([])
  })

  it('serviço de 0% com o mesmo preço não rouba a comissão do outro', () => {
    const c = setup()
    c.w.do(upsertService, { id: c.cut, name: 'Corte', priceCents: 5000, durationMin: 30, commissionBps: 0 })
    c.w.do(upsertService, { id: c.beard, name: 'Barba', priceCents: 5000, durationMin: 30 })
    sell(c, [c.cut, c.beard], 10000)
    expect(commissionStatement(c.w.state, c.ana, ...WEEK).rows.map((r) => [r.title, r.commissionCents])).toEqual([['Corte', 0], ['Barba', 2500]])
  })

  it('comissões antigas, sem o item gravado, também aparecem com o nome do serviço', () => {
    const c = setup()
    sell(c, [c.cut, c.cut, c.beard], 13333)
    const old = { ...c.w.state, commissions: c.w.state.commissions.map(({ saleItemId: _, ...rest }) => rest) }
    expect(commissionStatement(old, c.ana, ...WEEK)).toEqual(commissionStatement(c.w.state, c.ana, ...WEEK))
    expect(commissionStatement(old, c.ana, ...WEEK).summary[0]).toMatchObject({ title: 'Corte', qty: 2, commissionCents: 5000 })
  })

  it('estorno entra na semana em que aconteceu e o total bate com as comissões', () => {
    const c = setup()
    const sale = sell(c, [c.cut], 5000)
    c.w.now = '2026-03-10T13:00:00.000Z'
    c.w.do(refundSale, { saleId: sale.id, reason: 'erro' })
    expect(commissionStatement(c.w.state, c.ana, ...WEEK)).toMatchObject({ totalCents: 2500, rows: [{ refunded: true }] })
    expect(commissionStatement(c.w.state, c.ana, ...NEXT).totalCents).toBe(-2500)
  })

  it('pagar uma semana fechada deixa a seguinte pendente', () => {
    const c = setup()
    sell(c, [c.cut], 5000)
    c.w.now = '2026-03-09T13:00:00.000Z'
    sell(c, [c.beard], 3333)
    expect(pendingUpTo(c.w.state, c.ana, WEEK[1])).toBe(2500)
    expect(c.w.do(payCommissions, { barberId: c.ana, method: 'pix', upTo: WEEK[1] }).amountCents).toBe(2500)
    expect(commissionBalance(c.w.state, c.ana)).toEqual({ pendingCents: 1667, paidCents: 2500 })
    expect(commissionStatement(c.w.state, c.ana, ...WEEK)).toMatchObject({ totalCents: 2500, pendingCents: 0 })
    expect(commissionStatement(c.w.state, c.ana, ...NEXT).pendingCents).toBe(1667)
    expect(assertInvariants(c.w.state)).toEqual([])
  })
})

it('convite do barbeiro leva link e login', () => {
  const text = staffInvite('Samuel', 'Rafael Lima', 'r@x.com', 'https://app/entrar')
  expect(text).toContain('Fala, Rafael!')
  expect(text).toContain('https://app/entrar')
  expect(text).toContain('r@x.com')
})
