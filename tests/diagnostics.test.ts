import { afterEach, describe, expect, it, vi } from 'vitest'
import { isBackgroundNoise, report, reportsRemaining, resetReportsForTest } from '../src/integrations/diagnostics'

describe('diagnóstico remoto', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetReportsForTest()
  })

  it('envia o token e limita a 100 relatórios por sessão', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ token: 'sessao-teste' }) })
    await Promise.all(Array.from({ length: 105 }, (_, index) => report('toque_agendamento', { index })))
    expect(fetchMock).toHaveBeenCalledTimes(100)
    expect(reportsRemaining()).toBe(0)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/log')
    expect(fetchMock.mock.calls[0]?.[1]?.headers?.Authorization).toBe('Bearer sessao-teste')
  })

  it('ignora falha na rede sem lançar erro', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ token: 'sessao-teste' }) })
    await expect(report('erro_window', { mensagem: 'falhou' })).resolves.toBeUndefined()
  })

  it('envia falha de login sem token, mas não outros eventos anônimos', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { pathname: '/entrar' })
    vi.stubGlobal('localStorage', { getItem: () => null })
    await report('login_erro', { mensagem: 'servidor indisponível' })
    await report('toque', { alvo: 'button' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[1]?.headers?.Authorization).toBeUndefined()
  })

  it('interrupção do OneSignal e do iPhone em segundo plano não vira tela de erro', () => {
    const onesignal = Object.assign(new Error('Fetch is aborted'), { stack: 'json@[native code]\nM@https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.es6.js:1:3116' })
    expect(isBackgroundNoise(onesignal)).toBe(true)
    expect(isBackgroundNoise(new Error('An internal error was encountered in the Indexed Database server'))).toBe(true)
    expect(isBackgroundNoise(new TypeError("undefined is not an object (evaluating 'a.b')"))).toBe(false)
    expect(isBackgroundNoise(undefined)).toBe(false)
  })
})
