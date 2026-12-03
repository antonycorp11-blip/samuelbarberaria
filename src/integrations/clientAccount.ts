// Quem usa este celular: a equipe (login com senha) ou um cliente (conta lembrada após agendar).

const ACCOUNT = 'samuel-conta'
const MODE = 'samuel-modo'

export interface ClientAccount {
  id: string
  t: string
  name: string
}

export function clientAccount(): ClientAccount | null {
  try {
    const a = JSON.parse(localStorage.getItem(ACCOUNT) ?? 'null') as ClientAccount | null
    return a?.id && a.t ? a : null
  } catch {
    return null
  }
}

export function saveClientAccount(a: ClientAccount) {
  try {
    localStorage.setItem(ACCOUNT, JSON.stringify(a))
  } catch {
    // Sem armazenamento: o cliente entra de novo na próxima vez.
  }
}

export function forgetClientAccount() {
  try {
    localStorage.removeItem(ACCOUNT)
  } catch {
    // Nada guardado.
  }
}

/** A equipe marca o celular ao entrar; sem essa marca, o app abre na área do cliente. */
export function markTeamDevice() {
  try {
    localStorage.setItem(MODE, 'equipe')
  } catch {
    // Sem armazenamento: o login da equipe fica em /entrar.
  }
}

export function isTeamDevice(): boolean {
  try {
    return localStorage.getItem(MODE) === 'equipe'
  } catch {
    return false
  }
}

/**
 * Páginas do cliente usam o manifesto do app do cliente (abre em /cliente). O index.html já troca ao abrir
 * direto nelas; isto cobre quem chegou por um redirecionamento dentro do app.
 */
export function useClientManifest() {
  if (typeof document === 'undefined') return
  let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  if (link?.getAttribute('href') === '/cliente.webmanifest') return
  if (!link) {
    link = document.createElement('link')
    link.rel = 'manifest'
    document.head.appendChild(link)
  }
  link.setAttribute('href', '/cliente.webmanifest')
}
