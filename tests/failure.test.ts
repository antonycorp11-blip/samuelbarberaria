import { afterEach, describe, expect, it, vi } from 'vitest'
import { DomainError } from '../src/domain/errors'
import { createTouchBuffer } from '../src/integrations/diagnostics'
import { formatFailureText, generateFailureCode, showFailure } from '../src/ui/failure'
import { attempt, toast } from '../src/ui/kit'

vi.mock('../src/ui/failure', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/ui/failure')>()
  return { ...original, showFailure: vi.fn() }
})

afterEach(() => vi.restoreAllMocks())

describe('caixa-preta', () => {
  it('gera código curto no formato de suporte', () => {
    expect(generateFailureCode(() => 0)).toBe('E-AAAAA')
    expect(generateFailureCode()).toMatch(/^E-[A-Z2-9]{5}$/)
  })

  it('mantém somente os últimos 15 toques, na ordem', () => {
    const buffer = createTouchBuffer()
    for (let i = 0; i < 18; i++) buffer.add({ tipo: 'click', alvo: `button-${i}`, noTopo: 'button', horario: `hora-${i}` })
    expect(buffer.get()).toHaveLength(15)
    expect(buffer.get()[0]?.alvo).toBe('button-3')
    expect(buffer.get()[14]?.alvo).toBe('button-17')
  })

  it('monta detalhes copiáveis com motivo, contexto, formulário e toques', () => {
    const text = formatFailureText({
      codigo: 'E-7K3Q9', mode: 'relato', path: '/agenda', action: 'Não funcionou?', sheet: 'Novo agendamento',
      message: 'Usuário informou que não funcionou', status: 409, requestPath: '/api/command',
      stack: 'Error: falhou\n at save', date: '2026-12-08T10:00:00.000Z', build: 'build-x', actor: 'barber · Samuel',
      userAgent: 'teste', screen: '390 × 844', online: 'online',
      formState: { motivoBotao: 'Escolha o cliente' },
      touches: [{ tipo: 'pointerdown:touch', alvo: 'button', noTopo: 'div', horario: 'agora' }],
    })
    for (const part of ['E-7K3Q9', '/agenda', 'Novo agendamento', 'HTTP: 409', 'build-x', 'Escolha o cliente', 'pointerdown:touch']) {
      expect(text).toContain(part)
    }
  })

  it('mostra painel para erro comum e toast com código para regra de negócio', () => {
    const bad = vi.spyOn(toast, 'bad').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(attempt(() => { throw new Error('Banco indisponível') })).toBe(false)
    expect(showFailure).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(Error) }))
    expect(bad).not.toHaveBeenCalled()

    vi.mocked(showFailure).mockClear()
    expect(attempt(() => { throw new DomainError('slot_taken', 'Horário ocupado') })).toBe(false)
    expect(bad).toHaveBeenCalledWith('Horário ocupado · slot_taken')
    expect(showFailure).not.toHaveBeenCalled()
  })
})
