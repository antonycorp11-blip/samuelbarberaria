import { CalendarPlus, Crown, Gift, LogOut, Phone, Scissors } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, api } from '@/data/store'
import type { ClientArea, ClientAreaVisit } from '@/domain/clientArea'
import { formatBRL } from '@/domain/money'
import { brDate, dateKey, timeOf, weekdayLabel } from '@/domain/time'
import { clientAccount, forgetClientAccount, saveClientAccount, useClientManifest, type ClientAccount } from '@/integrations/clientAccount'
import { EmailFix } from '@/ui/emailFix'
import { Badge, Button, Card, Field, Input, toast } from '@/ui/kit'

type Area = Omit<ClientArea, 'upcoming'> & { upcoming: (ClientAreaVisit & { cancelT: string })[] }

const STATUS: Record<NonNullable<ClientArea['subscription']>['status'], { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  active: { label: 'Ativa', tone: 'ok' },
  pending: { label: 'Aguardando pagamento', tone: 'warn' },
  past_due: { label: 'Pagamento atrasado', tone: 'bad' },
  cancelled: { label: 'Cancelada', tone: 'muted' },
}

/** Celular da barbearia no formato do WhatsApp (com 55 do Brasil). */
const whatsapp = (phone: string) => {
  const digits = phone.replace(/\D/g, '')
  return digits.length <= 11 ? `55${digits}` : digits
}

const when = (iso: string) => `${weekdayLabel(dateKey(iso))}, ${brDate(dateKey(iso))} às ${timeOf(iso)}`

function Header({ title, sub }: { title: string; sub?: string }) {
  return (
    <header className="pt-safe px-4 pb-4">
      <div className="mb-3 flex items-center gap-3 pt-4">
        <img src="/logo.webp" alt="" width={52} height={52} className="rounded-xl" />
        <p className="text-sm font-semibold text-brass">Samuel Barber Shop</p>
      </div>
      <h1 className="font-display text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </header>
  )
}

/** Primeira vez neste celular: agendar, conhecer o clube, entrar ou criar a conta. */
function Welcome({ onEnter }: { onEnter: (a: ClientAccount) => void }) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = email && password.length >= (creating ? 6 : 1) && (!creating || (name && phone && birthDate))
  const enter = async () => {
    setBusy(true)
    try {
      onEnter(await api<ClientAccount>(`/api/public/client/${creating ? 'register' : 'login'}`, {
        method: 'POST', body: JSON.stringify(creating ? { name, phone, birthDate, email, password } : { email, password }),
      }))
    } catch (e) {
      toast.bad(e instanceof ApiError ? e.message : 'Não foi possível entrar. Confira a internet e tente de novo.')
    }
    setBusy(false)
  }
  return (
    <div className="mx-auto min-h-dvh max-w-lg pb-10">
      <Header title="Olá! Que bom ter você aqui." sub="Agende seu horário, acompanhe sua assinatura e seus serviços grátis." />
      <div className="space-y-2 px-4">
        <a href="/agendar" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass px-4 text-[15px] font-bold text-brass-ink">
          <CalendarPlus size={19} /> Agendar horário
        </a>
        <a href="/clube" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-surface px-4 text-[15px] font-bold">
          <Crown size={18} className="text-brass" /> Conhecer o clube
        </a>
      </div>
      <Card className="mx-4 mt-6 p-4">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void enter() }}>
          <div className="font-bold">{creating ? 'Criar minha conta' : 'Entrar na minha conta'}</div>
          {creating && (
            <>
              <p className="text-sm text-muted">Já agendou com a gente? Use o mesmo celular e a mesma data de nascimento.</p>
              <Field label="Nome"><Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Celular com DDD"><Input autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
              <Field label="Data de nascimento"><Input type="date" autoComplete="bday" min="1900-01-01" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} /></Field>
            </>
          )}
          <Field label="E-mail">
            <Input type="email" autoComplete={creating ? 'email' : 'username'} inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
            {creating && <EmailFix email={email} onFix={setEmail} />}
          </Field>
          <Field label="Senha" hint={creating ? 'Pelo menos 6 caracteres.' : undefined}>
            <Input type="password" autoComplete={creating ? 'new-password' : 'current-password'} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" block disabled={busy || !ready}>{busy ? 'Aguarde…' : creating ? 'Criar conta e entrar' : 'Entrar'}</Button>
        </form>
        <button type="button" onClick={() => { setCreating(!creating); setPassword('') }} className="mt-2 min-h-11 w-full text-sm font-bold text-brass">
          {creating ? 'Já tenho conta: entrar' : 'Primeira vez? Criar minha conta'}
        </button>
        {!creating && <p className="text-center text-xs text-muted">Esqueceu a senha? Fale com a barbearia para criar outra.</p>}
      </Card>
      <p className="mt-8 text-center">
        <Link to="/entrar" className="inline-block min-h-10 px-4 py-2 text-xs font-semibold text-muted">Acesso da equipe</Link>
      </p>
    </div>
  )
}

function VisitCard({ v, onCancel }: { v: ClientAreaVisit & { cancelT?: string }; onCancel?: () => void }) {
  return (
    <Card className="flex items-center gap-3 p-3.5">
      <div className="min-w-0 flex-1">
        <div className="font-bold">{when(v.start)}</div>
        <div className="truncate text-sm text-muted">{v.services.join(' + ')}{v.barber ? ` · ${v.barber}` : ''}</div>
      </div>
      {onCancel && <button type="button" onClick={onCancel} className="min-h-10 shrink-0 px-1 text-sm font-bold text-bad">Cancelar</button>}
    </Card>
  )
}

export default function ClientHomePage() {
  useClientManifest()
  const [account, setAccount] = useState<ClientAccount | null>(clientAccount)
  const [area, setArea] = useState<Area | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (a: ClientAccount) => {
    const res = await fetch(`/api/public/client/me?id=${encodeURIComponent(a.id)}&t=${encodeURIComponent(a.t)}`).catch(() => null)
    if (!res) return setError('Sem conexão com a barbearia. Tente de novo em instantes.')
    // Conta que não vale mais (cadastro removido): volta para a tela de entrada.
    if (res.status === 403) {
      forgetClientAccount()
      setAccount(null)
      return
    }
    if (!res.ok) return setError('A barbearia não respondeu. Tente de novo em instantes.')
    setError('')
    setArea((await res.json()) as Area)
  }, [])

  useEffect(() => {
    if (!account) return
    void load(account)
    const timer = setInterval(() => void load(account), 60_000)
    return () => clearInterval(timer)
  }, [account, load])

  if (!account) {
    return <Welcome onEnter={(a) => { saveClientAccount(a); setAccount(a) }} />
  }

  const cancel = async (v: Area['upcoming'][number]) => {
    if (!confirm(`Cancelar o horário de ${when(v.start)}?`)) return
    try {
      await api('/api/public/appointment/cancel', { method: 'POST', body: JSON.stringify({ id: v.id, t: v.cancelT }) })
      toast.ok('Horário cancelado')
      void load(account)
    } catch (e) {
      toast.bad(e instanceof ApiError ? e.message : 'Não foi possível cancelar. Confira a internet e tente de novo.')
    }
  }

  const first = (area?.name ?? account.name).split(' ')[0]
  const sub = area?.subscription
  return (
    <div className="mx-auto min-h-dvh max-w-lg pb-10">
      <Header title={`Olá, ${first}!`} sub="Sua conta na barbearia." />
      {error && <p className="mx-4 mb-3 rounded-xl bg-bad/15 p-3 text-sm text-bad">{error}</p>}

      <div className="px-4">
        <a href="/agendar" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brass px-4 text-[15px] font-bold text-brass-ink">
          <CalendarPlus size={19} /> Agendar horário
        </a>
      </div>

      {!area ? (
        <p className="px-4 pt-6 text-center text-sm text-muted">{error ? '' : 'Carregando…'}</p>
      ) : (
        <div className="space-y-6 px-4 pt-6">
          {(area.birthdayGiftToday || area.rewards > 0) && (
            <Card className="flex items-center gap-3 border border-brass/40 p-3.5">
              <Gift size={22} className="shrink-0 text-brass" />
              <div className="text-sm">
                {area.birthdayGiftToday && <div className="font-bold">Feliz aniversário! Hoje você tem um serviço grátis. 🎂</div>}
                {area.rewards > 0 && <div className="font-bold">{area.rewards === 1 ? 'Você tem 1 serviço grátis' : `Você tem ${area.rewards} serviços grátis`}</div>}
                <div className="text-muted">É só avisar no atendimento.</div>
              </div>
            </Card>
          )}

          <section>
            <h2 className="mb-2 text-sm font-bold text-muted uppercase">Próximos horários</h2>
            {area.upcoming.length === 0 ? (
              <Card className="p-4 text-sm text-muted">Nenhum horário marcado.</Card>
            ) : (
              <div className="space-y-2">{area.upcoming.map((v) => <VisitCard key={v.id} v={v} onCancel={() => void cancel(v)} />)}</div>
            )}
          </section>

          <section>
            <h2 className="mb-2 text-sm font-bold text-muted uppercase">Clube</h2>
            {sub ? (
              <Card className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold"><Crown size={18} className="text-brass" /> {sub.planName}</div>
                  <Badge tone={STATUS[sub.status].tone}>{STATUS[sub.status].label}</Badge>
                </div>
                <div className="text-sm text-muted">
                  {formatBRL(sub.priceCents)}/mês{sub.days ? ` · vale ${sub.days}` : ''}
                </div>
                {sub.status === 'active' && (
                  <div className="text-sm">
                    {sub.visitsPerCycle === null ? `${sub.usedVisits} ${sub.usedVisits === 1 ? 'visita' : 'visitas'} neste ciclo` : `${sub.usedVisits} de ${sub.visitsPerCycle} visitas usadas`}
                    {' · renova em '}{brDate(sub.periodEnd)}
                  </div>
                )}
                {sub.benefits.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted">{sub.benefits.map((b) => <li key={b}>{b}</li>)}</ul>}
                {(sub.status === 'past_due' || sub.status === 'pending') && <p className="text-sm text-warn">Confira o pagamento no e-mail ou fale com a barbearia.</p>}
              </Card>
            ) : area.clubFromCents !== null ? (
              <a href="/clube" className="block">
                <Card className="flex items-center gap-3 border border-brass/40 p-3.5">
                  <Crown size={22} className="shrink-0 text-brass" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Assine o clube</div>
                    <div className="text-[13px] text-muted">A partir de {formatBRL(area.clubFromCents)} no 1º mês</div>
                  </div>
                  <span className="shrink-0 text-sm font-bold text-brass">Conhecer</span>
                </Card>
              </a>
            ) : (
              <Card className="p-4 text-sm text-muted">O clube abre em breve.</Card>
            )}
          </section>

          {area.stampsRequired > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-bold text-muted uppercase">Cartão fidelidade</h2>
              <Card className="p-4">
                <div className="flex flex-wrap gap-1.5" aria-label={`${area.stamps} de ${area.stampsRequired} selos`}>
                  {Array.from({ length: area.stampsRequired }, (_, i) => (
                    <span key={i} className={`grid size-8 place-items-center rounded-full ${i < area.stamps ? 'bg-brass text-brass-ink' : 'bg-raised text-muted'}`}>
                      <Scissors size={14} />
                    </span>
                  ))}
                </div>
                <div className="mt-2 text-sm text-muted">{area.stamps} de {area.stampsRequired}: completou, ganha um serviço grátis.</div>
              </Card>
            </section>
          )}

          {area.history.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-bold text-muted uppercase">Últimas visitas</h2>
              <div className="space-y-2">{area.history.map((v) => <VisitCard key={v.id} v={v} />)}</div>
            </section>
          )}

          <section className="space-y-2 pt-2 text-center text-sm text-muted">
            {area.address && <div>{area.address}</div>}
            {area.shopPhone && (
              <a href={`https://wa.me/${whatsapp(area.shopPhone)}`} className="inline-flex min-h-10 items-center gap-1.5 font-bold text-brass">
                <Phone size={15} /> Falar com a barbearia
              </a>
            )}
          </section>
        </div>
      )}

      <div className="mt-8 flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={() => { forgetClientAccount(); setArea(null); setAccount(null) }}
          className="inline-flex min-h-10 items-center gap-1.5 px-4 text-sm font-semibold text-muted"
        >
          <LogOut size={15} /> Sair{area ? ` (não é ${first}?)` : ''}
        </button>
      </div>
    </div>
  )
}
