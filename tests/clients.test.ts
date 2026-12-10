import { describe, expect, it } from 'vitest'
import { bookOnline, createAppointment } from '../src/domain/agenda'
import { registerClient } from '../src/domain/clientArea'
import { matchesClientSearch, upsertClient } from '../src/domain/clients'
import { toISO } from '../src/domain/time'
import { setup } from './helpers'

const client = (name: string, phone: string) => ({
  name, phone, email: '', birthday: null, notes: '', marketingOptIn: false,
})

describe('cadastro de cliente pela equipe', () => {
  it('aceita cliente sem celular e permite agendar para ele', () => {
    const { w, ana, cut } = setup()
    const id = w.do(upsertClient, client('Pedro Novo', ''))
    expect(w.state.clients.find((c) => c.id === id)?.phone).toBe('')
    const appointment = w.do(createAppointment, {
      clientId: id, barberId: ana, serviceIds: [cut], start: toISO('2026-03-03', '10:00'),
    })
    expect(appointment.clientId).toBe(id)
    expect(() => w.do(registerClient, { name: 'Intruso', phone: '', email: 'x@teste.com', birthDate: '1990-01-01' })).toThrow(/celular/)
  })

  it('aceita dois clientes sem celular sem acusar duplicado', () => {
    const { w } = setup()
    const first = w.do(upsertClient, client('Pedro Novo', ''))
    const second = w.do(upsertClient, client('Lucas Novo', ''))
    expect(first).not.toBe(second)
    expect(w.state.clients.filter((c) => c.phone === '')).toHaveLength(2)
  })

  it('recusa celular preenchido inválido', () => {
    const { w } = setup()
    expect(() => w.do(upsertClient, client('Pedro Novo', '(11) 9999'))).toThrow(/celular com DDD/)
    expect(w.state.clients.some((c) => c.name === 'Pedro Novo')).toBe(false)
  })

  it('busca nome sem acento e celular digitado com máscara ou +55', () => {
    const { w, joao } = setup()
    const found = w.state.clients.find((c) => c.id === joao)!
    expect(matchesClientSearch(found, 'joao')).toBe(true)
    expect(matchesClientSearch(found, 'JOÃO')).toBe(true)
    expect(matchesClientSearch(found, '(11) 99999-0001')).toBe(true)
    expect(matchesClientSearch(found, '+55 (11) 99999-0001')).toBe(true)
    expect(matchesClientSearch(found, '999')).toBe(true)
    expect(matchesClientSearch(found, '99')).toBe(false)
  })
})

describe('agendamento online', () => {
  it('continua exigindo celular', () => {
    const { w, ana, cut } = setup()
    const before = w.state.clients.length
    expect(() => w.do(bookOnline, {
      name: 'Cliente Online', phone: '', email: 'online@teste.com', birthDate: '1990-03-15',
      serviceIds: [cut], barberId: ana, start: toISO('2026-03-03', '10:00'), marketingOptIn: false,
    })).toThrow(/celular com DDD/)
    expect(w.state.clients).toHaveLength(before)
  })
})
