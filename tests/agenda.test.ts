import { describe, expect, it } from 'vitest'
import {
  addToWaitlist, availableSlots, bookOnline, cancelAppointment, createAppointment, createBlock, findFitIns,
  onlineSlots, rescheduleAppointment, setAppointmentStatus,
} from '../src/domain/agenda'
import { upsertClient } from '../src/domain/clients'
import { upsertBarber } from '../src/domain/team'
import { timeOf, toISO } from '../src/domain/time'
import { assertInvariants, setup } from './helpers'

const at = (t: string) => toISO('2026-03-03', t)

describe('agendamento', () => {
  it('impede dois clientes no mesmo horário do mesmo barbeiro', () => {
    const { w, ana, cut, joao, maria } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    expect(() =>
      w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: at('10:15') }),
    ).toThrow(/já tem atendimento/)
  })

  it('permite horário colado no anterior e em outro barbeiro', () => {
    const { w, ana, beto, cut, joao, maria } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: at('10:30') })
    w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: at('09:30') })
    w.do(createAppointment, { clientId: maria, barberId: beto, serviceIds: [cut], start: at('10:00') })
    expect(assertInvariants(w.state)).toEqual([])
  })

  it('registra horários passados de hoje e ontem sem enfileirar confirmação', () => {
    const { w, ana, cut, joao } = setup()
    w.now = toISO('2026-03-03', '15:00')
    const today = (t: string) => toISO('2026-03-03', t)
    const yesterday = (t: string) => toISO('2026-03-02', t)
    const before = w.state.messages.length
    const todayAppt = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: today('10:00') })
    const yesterdayAppt = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: yesterday('10:00') })
    expect(todayAppt).toMatchObject({ status: 'scheduled', start: today('10:00') })
    expect(yesterdayAppt).toMatchObject({ status: 'scheduled', start: yesterday('10:00') })
    expect(w.state.appointments).toEqual(expect.arrayContaining([todayAppt, yesterdayAppt]))
    expect(w.state.messages.length).toBe(before)
    expect(availableSlots(w.state, ana, '2026-03-03', 30, today('00:00'))).toContain(today('09:00'))
    expect(availableSlots(w.state, ana, '2026-03-02', 30, yesterday('00:00'))).toContain(yesterday('09:00'))
    // O link do cliente continua oferecendo apenas horários futuros.
    expect(availableSlots(w.state, ana, '2026-03-03', 30, w.now).every((x) => x >= w.now)).toBe(true)
  })

  it('a grade inclui o horário corrente arredondado para baixo', () => {
    const { w, ana } = setup()
    w.now = toISO('2026-03-02', '10:07')
    const slots = availableSlots(w.state, ana, '2026-03-02', 30, toISO('2026-03-02', '00:00'))
    expect(slots.filter((s) => s < w.now)).toContain(toISO('2026-03-02', '10:00'))
    expect(slots).toContain(toISO('2026-03-02', '09:45'))
  })

  it('equipe marca em folga, dia fechado, fora do horário e além da janela online', () => {
    const { w, ana, cut, joao } = setup()
    const base = { clientId: joao, barberId: ana, serviceIds: [cut] }
    const b = w.state.barbers.find((x) => x.id === ana)!
    w.do(upsertBarber, { ...b, daysOff: [0, 2] })
    w.do((d) => { d.settings.hours[1] = null }, undefined)
    for (const start of [at('10:00'), toISO('2026-03-08', '10:00'), toISO('2026-03-09', '10:00'),
      toISO('2026-03-04', '08:00'), toISO('2026-03-04', '19:45'), toISO('2026-03-30', '10:00')]) {
      expect(w.do(createAppointment, { ...base, start }).start).toBe(start)
    }
    expect(() => w.do(createAppointment, { ...base, start: toISO('2026-03-04', '23:30') })).toThrow(/mesmo dia/)
    expect(() => w.do(createAppointment, { ...base, start: toISO('2026-03-04', '23:45') })).toThrow(/mesmo dia/)
  })

  it('equipe marca no intervalo e sobre bloqueio, sem mudar os horários sugeridos', () => {
    const { w, ana, cut, joao } = setup()
    const b = w.state.barbers.find((x) => x.id === ana)!
    w.do(upsertBarber, { ...b, breakStart: '12:00', breakEnd: '13:00' })
    const base = { clientId: joao, barberId: ana, serviceIds: [cut] }
    w.do(createAppointment, { ...base, start: at('11:45') })
    w.do(createBlock, { barberId: ana, start: at('15:00'), end: at('16:00'), reason: 'Médico' })
    w.do(createAppointment, { ...base, start: at('15:30') })
    expect(availableSlots(w.state, ana, '2026-03-03', 30, w.now).map(timeOf)).not.toContain('15:00')
  })

  it('não deixa bloquear por cima de atendimento marcado', () => {
    const { w, ana, cut, joao } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    expect(() => w.do(createBlock, { barberId: ana, start: at('09:00'), end: at('11:00'), reason: '' })).toThrow(/Remarque/)
  })

  it('cancelar libera o horário e avisa a lista de espera', () => {
    const { w, ana, cut, joao, maria } = setup()
    const a = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    w.do(addToWaitlist, { clientId: maria, serviceIds: [cut], barberId: null, date: '2026-03-03' })
    w.do(cancelAppointment, { id: a.id })
    expect(w.state.waitlist[0]?.status).toBe('notified')
    expect(w.state.messages.some((m) => m.kind === 'waitlist_slot' && m.to === 'maria@teste.com')).toBe(true)
    w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: at('10:00') })
  })

  it('lista de espera não recebe vaga que não comporta o serviço', () => {
    const { w, ana, cut, beard, joao, maria } = setup()
    const a = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    w.do(addToWaitlist, { clientId: maria, serviceIds: [cut, beard], barberId: null, date: '2026-03-03' })
    w.do(cancelAppointment, { id: a.id })
    expect(w.state.waitlist[0]?.status).toBe('waiting')
  })

  it('remarcar não colide consigo mesmo e valida o novo horário', () => {
    const { w, ana, cut, joao, maria } = setup()
    const a = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    w.do(createAppointment, { clientId: maria, barberId: ana, serviceIds: [cut], start: at('11:00') })
    w.do(rescheduleAppointment, { id: a.id, barberId: ana, start: at('10:15') })
    expect(() => w.do(rescheduleAppointment, { id: a.id, barberId: ana, start: at('10:45') })).toThrow()
    expect(() => w.do(rescheduleAppointment, { id: a.id, barberId: ana, start: toISO('2026-03-01', '10:00') })).toThrow(/passado/)
    w.do(createBlock, { barberId: ana, start: at('16:00'), end: at('17:00'), reason: 'Médico' })
    w.do(rescheduleAppointment, { id: a.id, barberId: ana, start: at('16:15') })
    expect(w.state.appointments.find((x) => x.id === a.id)?.start).toBe(at('16:15'))
    w.do(rescheduleAppointment, { id: a.id, barberId: ana, start: toISO('2026-03-08', '08:00') })
    expect(w.state.appointments.find((x) => x.id === a.id)?.start).toBe(toISO('2026-03-08', '08:00'))
  })

  it('não permite status inválido', () => {
    const { w, ana, cut, joao } = setup()
    const a = w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('10:00') })
    w.do(cancelAppointment, { id: a.id })
    expect(() => w.do(setAppointmentStatus, { id: a.id, status: 'confirmed' })).toThrow(/inválida/)
  })

  it('encaixe devolve o horário livre mais próximo entre todos os barbeiros', () => {
    const { w, ana, cut, joao } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: toISO('2026-03-02', '09:00') })
    const fits = findFitIns(w.state, { durationMin: 30, from: w.now })
    expect(fits[0]?.start).toBe(toISO('2026-03-02', '09:00'))
    expect(fits[0]?.barberId).not.toBe(ana)
  })
})

describe('agendamento online', () => {
  const data = { name: 'Novo Cliente', phone: '(11) 98888-7777', email: 'NOVO@teste.com', birthDate: '1990-03-15', marketingOptIn: false }

  it('cria cliente, normaliza dados e reaproveita cadastro pelo celular', () => {
    const { w, ana, cut } = setup()
    const before = w.state.clients.length
    w.do(bookOnline, { ...data, serviceIds: [cut], barberId: ana, start: at('10:00') })
    w.do(bookOnline, { ...data, phone: '+55 11 98888-7777', serviceIds: [cut], barberId: ana, start: at('11:00') })
    expect(w.state.clients.length).toBe(before + 1)
    expect(w.state.clients.at(-1)?.email).toBe('novo@teste.com')
    expect(w.state.clients.at(-1)).toMatchObject({ birthDate: '1990-03-15', birthday: '03-15' })
    expect(w.state.appointments.every((a) => a.source === 'online')).toBe(true)
  })

  it('recusa data de nascimento ausente ou inválida', () => {
    const { w, ana, cut } = setup()
    const input = { ...data, serviceIds: [cut], barberId: ana, start: at('10:00') }
    for (const birthDate of ['', '2026-02-30', '1899-12-31', '2027-01-01']) {
      expect(() => w.do(bookOnline, { ...input, birthDate })).toThrow(/Informe sua data de nascimento/)
    }
    expect(w.state.appointments).toHaveLength(0)
  })

  it('completa o cadastro antigo e preserva uma data completa', () => {
    const { w, ana, cut, joao } = setup()
    const client = w.state.clients.find((c) => c.id === joao)!
    w.do(upsertClient, { ...client, birthday: '04-20' })
    const input = { ...data, phone: client.phone, email: client.email, serviceIds: [cut], barberId: ana }
    w.do(bookOnline, { ...input, birthDate: '1988-05-10', start: at('10:00') })
    expect(w.state.clients.find((c) => c.id === joao)).toMatchObject({ birthDate: '1988-05-10', birthday: '05-10' })
    w.do(bookOnline, { ...input, birthDate: '2000-06-11', start: at('11:00') })
    expect(w.state.clients.find((c) => c.id === joao)).toMatchObject({ birthDate: '1988-05-10', birthday: '05-10' })
  })

  it('recusa horário sem a antecedência mínima e além da janela', () => {
    const { w, ana, cut } = setup()
    const base = { ...data, serviceIds: [cut], barberId: ana }
    expect(() => w.do(bookOnline, { ...base, start: toISO('2026-03-02', '09:30') })).toThrow(/disponível/)
    expect(() => w.do(bookOnline, { ...base, start: toISO('2026-06-02', '10:00') })).toThrow(/abriu/)
  })

  it('continua recusando folga, fechamento, horário externo, intervalo e bloqueio', () => {
    const { w, ana, cut } = setup()
    const b = w.state.barbers.find((x) => x.id === ana)!
    w.do(upsertBarber, { ...b, daysOff: [0, 2], breakStart: '12:00', breakEnd: '13:00' })
    w.do((d) => { d.settings.hours[1] = null }, undefined)
    w.do(createBlock, { barberId: ana, start: toISO('2026-03-04', '15:00'), end: toISO('2026-03-04', '16:00'), reason: 'Médico' })
    const base = { ...data, serviceIds: [cut], barberId: ana }
    for (const [start, message] of [
      [at('10:00'), /não atende/],
      [toISO('2026-03-08', '10:00'), /não atende/],
      [toISO('2026-03-09', '10:00'), /não atende/],
      [toISO('2026-03-04', '08:00'), /Fora do horário/],
      [toISO('2026-03-04', '19:45'), /Fora do horário/],
      [toISO('2026-03-04', '11:45'), /intervalo/],
      [toISO('2026-03-04', '15:30'), /Médico/],
    ] as const) {
      expect(() => w.do(bookOnline, { ...base, start })).toThrow(message)
    }
    expect(w.state.appointments).toHaveLength(0)
  })

  it('segundo cliente no mesmo instante perde a corrida sem criar cadastro solto', () => {
    const { w, ana, cut } = setup()
    w.do(bookOnline, { ...data, serviceIds: [cut], barberId: ana, start: at('10:00') })
    const count = w.state.clients.length
    expect(() =>
      w.do(bookOnline, { ...data, phone: '11977776666', serviceIds: [cut], barberId: ana, start: at('10:00') }),
    ).toThrow()
    expect(w.state.clients.length).toBe(count)
  })

  it('sem preferência distribui para o barbeiro com menos atendimentos no dia', () => {
    const { w, ana, beto, cut, joao } = setup()
    w.do(createAppointment, { clientId: joao, barberId: ana, serviceIds: [cut], start: at('09:00') })
    const slot = onlineSlots(w.state, null, '2026-03-03', 30, w.now).find((x) => timeOf(x.start) === '14:00')
    expect(slot?.barberId).toBe(beto)
  })
})
