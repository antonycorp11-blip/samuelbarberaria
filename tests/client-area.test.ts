import { describe, expect, it } from 'vitest'
import { createAppointment } from '../src/domain/agenda'
import { upsertClient } from '../src/domain/clients'
import { clientAreaView, findClientForLogin } from '../src/domain/clientArea'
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

  it('login exige celular e data de nascimento iguais ao cadastro', () => {
    const { w } = setup()
    const id = w.do(upsertClient, { name: 'Pedro', phone: '65999998888', email: 'p@teste.com', birthday: null, birthDate: '1995-07-20', notes: '', marketingOptIn: false } as never)
    expect(findClientForLogin(w.state, '(65) 99999-8888', '1995-07-20')).toBe(id)
    expect(findClientForLogin(w.state, '+55 65 99999-8888', '1995-07-20')).toBe(id)
    expect(findClientForLogin(w.state, '65999998888', '1995-07-21')).toBeNull()
    expect(findClientForLogin(w.state, '65999998888', '')).toBeNull()
  })
})
