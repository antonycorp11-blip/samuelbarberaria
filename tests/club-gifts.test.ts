import { describe, expect, it } from 'vitest'
import { upsertClient } from '../src/domain/clients'
import { birthdayGiftFor, checkout, refundSale } from '../src/domain/sales'
import { firstMonthPrice, subscribe, upsertPlan } from '../src/domain/subscriptions'
import { assertInvariants, setup } from './helpers'

function clube(extra: Record<string, unknown> = {}) {
  const ctx = setup()
  const { w, cut, joao } = ctx
  const planId = w.do(upsertPlan, {
    name: 'Basic Clube', priceCents: 6500, firstMonthPriceCents: 5500, visitsPerCycle: null, serviceIds: [cut],
    productDiscountBps: 0, serviceDiscountBps: 1000, birthdayFreeService: true, referralFreeService: true, benefits: [], ...extra,
  })
  // João faz aniversário hoje (relógio do teste: 02/03/2026).
  const today = w.today.slice(5)
  const c = w.state.clients.find((x) => x.id === joao)!
  w.do(upsertClient, { id: joao, name: c.name, phone: c.phone, email: c.email, birthDate: `1990-${today}`, notes: '', marketingOptIn: true })
  w.do(subscribe, { clientId: joao, planId, payWith: 'pix' })
  return { ...ctx, planId }
}

describe('preço do 1º mês', () => {
  it('usa o preço do 1º mês quando é menor e recusa valor maior que a mensalidade', () => {
    const { w, cut } = setup()
    const id = w.do(upsertPlan, { name: 'P', priceCents: 8000, firstMonthPriceCents: 7500, visitsPerCycle: null, serviceIds: [cut], productDiscountBps: 0, benefits: [] })
    expect(firstMonthPrice(w.state.plans.find((p) => p.id === id)!)).toBe(7500)
    expect(() => w.do(upsertPlan, { name: 'Q', priceCents: 8000, firstMonthPriceCents: 9000, visitsPerCycle: null, serviceIds: [cut], productDiscountBps: 0, benefits: [] })).toThrow(/1º mês/)
  })
})

describe('brinde de aniversário do clube', () => {
  it('no dia do aniversário, o serviço avulso mais caro sai grátis e a comissão é sobre o preço cheio', () => {
    const { w, ana, beard, joao } = clube()
    expect(birthdayGiftFor(w.state, joao, w.today)).not.toBeNull()
    const sale = w.do(checkout, { clientId: joao, barberId: ana, items: [{ kind: 'service', refId: beard, qty: 1 }], useBirthdayGift: true, payments: [] })
    expect(sale.items[0]).toMatchObject({ coverage: 'gift', netCents: 0 })
    expect(w.state.commissions.find((c) => c.saleId === sale.id)).toMatchObject({ baseCents: 3333 })
    expect(() => w.do(checkout, { clientId: joao, barberId: ana, items: [{ kind: 'service', refId: beard, qty: 1 }], useBirthdayGift: true, payments: [] })).toThrow(/uma vez por ano/)
    assertInvariants(w.state)
  })

  it('o estorno devolve o brinde do ano', () => {
    const { w, ana, beard, joao } = clube()
    const sale = w.do(checkout, { clientId: joao, barberId: ana, items: [{ kind: 'service', refId: beard, qty: 1 }], useBirthdayGift: true, payments: [] })
    w.do(refundSale, { saleId: sale.id, reason: 'teste' })
    expect(birthdayGiftFor(w.state, joao, w.today)).not.toBeNull()
  })

  it('não vale fora do dia, para plano sem o benefício ou para quem não é assinante', () => {
    const { w, ana, beard, joao, maria } = clube({ birthdayFreeService: false })
    expect(birthdayGiftFor(w.state, joao, w.today)).toBeNull()
    expect(birthdayGiftFor(w.state, maria, w.today)).toBeNull()
    expect(() => w.do(checkout, { clientId: maria, barberId: ana, items: [{ kind: 'service', refId: beard, qty: 1 }], useBirthdayGift: true, payments: [{ method: 'pix', amountCents: 3333 }] })).toThrow(/aniversário/)
  })

  it('quem nasceu em 29/02 ganha no dia 28 em ano não bissexto', () => {
    const { w, joao } = clube()
    const c = w.state.clients.find((x) => x.id === joao)!
    w.do(upsertClient, { id: joao, name: c.name, phone: c.phone, email: c.email, birthDate: '1992-02-29', notes: '', marketingOptIn: true })
    expect(birthdayGiftFor(w.state, joao, '2026-02-28')).not.toBeNull()
    expect(birthdayGiftFor(w.state, joao, '2028-02-28')).toBeNull()
  })
})

describe('serviço grátis por indicação', () => {
  it('o 1º atendimento pago do indicado dá um serviço grátis ao assinante que indicou, uma vez só', () => {
    const { w, ana, cut, joao } = clube()
    const novo = w.do(upsertClient, { name: 'Pedro Novo', phone: '11999990009', email: '', birthday: null, notes: '', marketingOptIn: false, referredBy: joao })
    const before = w.state.clients.find((c) => c.id === joao)!.rewards
    w.do(checkout, { clientId: novo, barberId: ana, items: [{ kind: 'service', refId: cut, qty: 1 }], payments: [{ method: 'pix', amountCents: 5000 }] })
    expect(w.state.clients.find((c) => c.id === joao)!.rewards).toBe(before + 1)
    expect(w.state.messages.some((m) => m.body.includes('ganhou um serviço grátis pela indicação de Pedro Novo'))).toBe(true)
    w.do(checkout, { clientId: novo, barberId: ana, items: [{ kind: 'service', refId: cut, qty: 1 }], payments: [{ method: 'pix', amountCents: 5000 }] })
    expect(w.state.clients.find((c) => c.id === joao)!.rewards).toBe(before + 1)
    assertInvariants(w.state)
  })

  it('quem indicou sem ser assinante (ou com plano sem o benefício) não ganha nada', () => {
    const { w, ana, cut, maria } = clube()
    const novo = w.do(upsertClient, { name: 'Lia Nova', phone: '11999990008', email: '', birthday: null, notes: '', marketingOptIn: false, referredBy: maria })
    w.do(checkout, { clientId: novo, barberId: ana, items: [{ kind: 'service', refId: cut, qty: 1 }], payments: [{ method: 'pix', amountCents: 5000 }] })
    expect(w.state.clients.find((c) => c.id === maria)!.rewards).toBe(0)
  })

  it('indicação só vale no cadastro de cliente novo e para um cliente que existe', () => {
    const { w, joao } = clube()
    const id = w.do(upsertClient, { name: 'Ana Nova', phone: '11999990007', email: '', birthday: null, notes: '', marketingOptIn: false, referredBy: 'nao-existe' })
    expect(w.state.clients.find((c) => c.id === id)!.referredBy).toBeNull()
    const c = w.state.clients.find((x) => x.id === joao)!
    w.do(upsertClient, { id: joao, name: c.name, phone: c.phone, email: c.email, notes: '', marketingOptIn: true, referredBy: id })
    expect(w.state.clients.find((x) => x.id === joao)!.referredBy ?? null).toBeNull()
  })
})
