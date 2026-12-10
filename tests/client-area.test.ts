import { describe, expect, it } from 'vitest'
import { createAppointment } from '../src/domain/agenda'
import { upsertClient } from '../src/domain/clients'
import { clientAreaView, registerClient } from '../src/domain/clientArea'
import { toISO } from '../src/domain/time'
import { setup } from './helpers'

describe('área do cliente', () => {
  it('mostra só os horários e dados do próprio cliente', () => {
    const { w, ana, cut, joao, maria } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: toISO('2026-03-03', '10:00') })
    w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: toISO('2026-03-03', '11:00') })
    const view = clientAreaView(w.state, joao, w.now)!
    expect(view.name).toBe('João Silva')
    expect(view.upcoming).toHaveLength(1)
    expect(view.upcoming[0]).toMatchObject({ barber: 'Ana', services: ['Corte'] })
    expect(JSON.stringify(view)).not.toMatch(/Maria/)
    expect(view.subscription).toBeNull()
    expect(clientAreaView(w.state, 'nao-existe', w.now)).toBeNull()
  })

  it('criar conta: cliente novo entra; cadastro existente só com os dados certos', () => {
    const { w } = setup()
    const novo = { name: 'Novo Cliente', phone: '(65) 98888-7777', email: 'Novo@teste.com', birthDate: '1990-01-02' }
    const novoId = w.do(registerClient, novo)
    expect(w.state.clients.find((c) => c.id === novoId)).toMatchObject({ phone: '65988887777', email: 'novo@teste.com', birthDate: '1990-01-02' })
    const add = (phone: string, email: string, birthDate: string | null) =>
      w.do(upsertClient, { name: 'Pedro', phone, email, birthDate, notes: '', marketingOptIn: false })
    const id = add('65999998888', 'p@teste.com', '1995-07-20')
    expect(() => w.do(registerClient, { ...novo, phone: '65999998888', birthDate: '1995-07-21' })).toThrow(/outros dados/)
    expect(w.do(registerClient, { ...novo, phone: '+55 65 99999-8888', birthDate: '1995-07-20' })).toBe(id)
    // Cadastro sem nascimento: vale o e-mail que a barbearia já tinha.
    const semData = add('65999990000', 'ze@teste.com', null)
    expect(() => w.do(registerClient, { ...novo, phone: '65999990000' })).toThrow(/outros dados/)
    expect(w.do(registerClient, { ...novo, phone: '65999990000', email: 'ze@teste.com' })).toBe(semData)
    expect(w.state.clients.find((c) => c.id === semData)?.birthDate).toBe('1990-01-02')
  })
})
