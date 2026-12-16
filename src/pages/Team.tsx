import { Copy, MessageCircle, Plus, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { api, exec, nowISO, useActor, useDb } from '@/data/store'
import { METHOD_LABEL } from '@/domain/finance'
import { formatBps, formatBRL } from '@/domain/money'
import { barberRanking } from '@/domain/reports'
import { commissionBalance, commissionStatement, payCommissions, pendingUpTo, upsertBarber, type StatementRow } from '@/domain/team'
import { addDays, dateKey, dayLabel, periodOf, startOfMonth, timeOf, weekdayLabel, weekdayNames, type Period } from '@/domain/time'
import type { Barber, ID, PaymentMethod } from '@/domain/types'
import { staffInvite, waLink } from '@/domain/whatsapp'
import {
  attempt, Avatar, Badge, Button, Card, Chips, cx, Empty, Field, IconButton, Input, List, Meter, PageHeader, PercentInput, Row, Section, Segmented, Sheet, Stat, toast, Toggle,
} from '@/ui/kit'
import { EmailFix } from '@/ui/emailFix'
import { showFailure } from '@/ui/failure'
import { PeriodPicker } from '@/ui/period'

const METHODS = (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((value) => ({ value, label: METHOD_LABEL[value] }))

function BarberForm({ barber, onClose, onCreated }: { barber?: Barber; onClose: () => void; onCreated: (id: ID) => void }) {
  const [name, setName] = useState(barber?.name ?? '')
  const [email, setEmail] = useState(barber?.email ?? '')
  const [phone, setPhone] = useState(barber?.phone ?? '')
  const [serviceBps, setServiceBps] = useState(barber?.serviceBps ?? 5000)
  const [productBps, setProductBps] = useState(barber?.productBps ?? 1000)
  const [daysOff, setDaysOff] = useState<number[]>(barber?.daysOff ?? [0])
  const [breakStart, setBreakStart] = useState(barber?.breakStart ?? '')
  const [breakEnd, setBreakEnd] = useState(barber?.breakEnd ?? '')
  const [active, setActive] = useState(barber?.active ?? true)
  const save = () => {
    let id: ID | null = null
    const ok = attempt(
      () => { id = exec(upsertBarber, {
        id: barber?.id, name, email, phone, serviceBps, productBps, daysOff, breakStart: breakStart || null, breakEnd: breakEnd || null, active,
      }) },
      'Profissional salvo',
    )
    if (!ok) return
    onClose()
    // Recém-cadastrado: já abre onde se cria o acesso e se envia o link.
    if (!barber && id) onCreated(id)
  }
  return (
    <Sheet title={barber ? 'Editar profissional' : 'Novo profissional'} onClose={onClose} footer={<Button variant="primary" block onClick={save}>Salvar</Button>}>
      <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="E-mail"><Input inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} /><EmailFix email={email} onFix={setEmail} /></Field>
      <Field label="Celular"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Comissão serviços (%)"><PercentInput value={serviceBps} onChange={setServiceBps} /></Field>
        <Field label="Comissão produtos (%)"><PercentInput value={productBps} onChange={setProductBps} /></Field>
      </div>
      <div>
        <span className="mb-1.5 block text-[13px] font-bold text-muted">Folgas</span>
        <div className="grid grid-cols-7 gap-1">
          {weekdayNames.map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={daysOff.includes(i)}
              onClick={() => setDaysOff((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]))}
              className={cx('min-h-11 rounded-lg text-xs font-bold uppercase', daysOff.includes(i) ? 'bg-brass text-brass-ink' : 'bg-raised')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Intervalo: início"><Input type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} /></Field>
        <Field label="Intervalo: fim"><Input type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} /></Field>
      </div>
      {barber && <Toggle checked={active} onChange={setActive} label="Ativo" hint="Inativos saem da agenda, o histórico fica." />}
    </Sheet>
  )
}

function StaffAccess({ barberId, name, phone, initialEmail }: { barberId: ID; name: string; phone: string; initialEmail: string }) {
  const db = useDb()
  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const link = `${location.origin}/entrar`
  const copy = () =>
    void navigator.clipboard?.writeText(link).then(() => toast.ok('Link copiado'), () => toast.bad('Não foi possível copiar.'))
  const save = async () => {
    try {
      await api('/api/staff', { method: 'POST', body: JSON.stringify({ email, password, barberId, name }) })
      setPassword('')
      toast.ok('Acesso salvo. Agora envie o link.')
    } catch (e) {
      showFailure({ error: e, action: 'salvar acesso', component: 'StaffAccess' })
    }
  }
  return (
    <>
      <div className="space-y-2 rounded-xl bg-raised p-3">
        <span className="block text-[13px] font-bold text-muted">Acesso ao app</span>
        <Input type="email" autoCapitalize="none" autoComplete="off" placeholder="E-mail de login" value={email} onChange={(e) => setEmail(e.target.value)} /><EmailFix email={email} onFix={setEmail} />
        <Input type="password" autoComplete="new-password" placeholder="Nova senha (mín. 8)" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button block variant="primary" disabled={!email || password.length < 8} onClick={() => void save()}>Salvar acesso</Button>
      </div>
      <div className="space-y-2 rounded-xl bg-raised p-3">
        <span className="block text-[13px] font-bold text-muted">Link para enviar ao barbeiro</span>
        <p className="text-sm font-semibold break-all">{link}</p>
        <a
          href={waLink(phone, staffInvite(db.settings.shopName, name, email, link))}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#25d366] px-4 text-[15px] font-bold text-[#06210f] active:brightness-90"
        >
          <MessageCircle size={18} /> Enviar no WhatsApp
        </a>
        <Button block className="bg-surface" onClick={copy}><Copy size={17} /> Copiar link</Button>
        <p className="text-xs text-muted">Salve o acesso acima antes de enviar. A senha não vai na mensagem: passe direto para ele.</p>
      </div>
    </>
  )
}

const COVERAGE = { subscription: 'Plano', reward: 'Fidelidade', gift: 'Brinde' }

function StatementLine({ row: r }: { row: StatementRow }) {
  const paid = r.coverage === 'subscription'
    ? 'Plano: a comissão entra quando o ciclo do clube fecha'
    : [r.coverage && COVERAGE[r.coverage], `${formatBRL(r.baseCents)}${r.bps ? ` × ${formatBps(r.bps)}` : ''}`].filter(Boolean).join(' · ')
  return (
    <div className="flex items-start gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold">{r.qty > 1 ? `${r.qty}× ` : ''}{r.title}{r.refunded && <> <Badge tone="bad">Estornado</Badge></>}</div>
        <div className="text-[13px] text-muted">{timeOf(r.at)}{r.client ? ` · ${r.client}` : ''}</div>
        <div className="tnum text-[13px] text-muted">{paid}</div>
      </div>
      <div className={cx('tnum shrink-0 text-sm font-bold', r.commissionCents < 0 && 'text-bad')}>{formatBRL(r.commissionCents)}</div>
    </div>
  )
}

function Statement({ barberId, period }: { barberId: ID; period: Period }) {
  const db = useDb()
  const { from, to } = periodOf(period)
  const st = useMemo(() => commissionStatement(db, barberId, from, to), [db, barberId, from, to])
  const days = useMemo(() => [...new Set(st.rows.map((r) => dateKey(r.at)))], [st])
  if (st.rows.length === 0) {
    return <p className="rounded-xl bg-raised p-4 text-center text-sm text-muted">Nada feito {period.mode === 'week' ? 'nesta semana' : 'neste mês'}.</p>
  }
  return (
    <>
      <div className="divide-y divide-line/70 overflow-hidden rounded-xl bg-raised">
        {st.summary.map((g) => <Row key={`${g.kind}:${g.title}`} title={`${g.qty}× ${g.title}`} right={formatBRL(g.commissionCents)} />)}
        <Row title={<span className="font-extrabold">Comissão {period.mode === 'week' ? 'da semana' : 'do mês'}</span>} right={<span className="text-base font-extrabold">{formatBRL(st.totalCents)}</span>} />
        {st.totalCents !== 0 && (
          <Row
            title="Falta pagar"
            right={st.pendingCents === 0 ? <Badge tone="ok">Tudo pago</Badge> : <span className="text-warn">{formatBRL(st.pendingCents)}</span>}
          />
        )}
      </div>
      {days.map((day) => {
        const rows = st.rows.filter((r) => dateKey(r.at) === day)
        return (
          <div key={day}>
            <div className="mb-1.5 flex justify-between text-[13px] font-bold text-muted">
              <span>{weekdayLabel(day)}, {dayLabel(day)}</span>
              <span className="tnum">{formatBRL(rows.reduce((t, r) => t + r.commissionCents, 0))}</span>
            </div>
            <div className="divide-y divide-line/70 overflow-hidden rounded-xl bg-raised">
              {rows.map((r) => <StatementLine key={r.id} row={r} />)}
            </div>
          </div>
        )
      })}
    </>
  )
}

function BarberSheet({ id, initialTab, onClose, onEdit }: { id: ID; initialTab: 'money' | 'access'; onClose: () => void; onEdit: () => void }) {
  const db = useDb()
  const actor = useActor()
  const today = dateKey(nowISO())
  const [tab, setTab] = useState(initialTab)
  const [period, setPeriod] = useState<Period>({ mode: 'week', anchor: today })
  const [method, setMethod] = useState<PaymentMethod>('pix')
  const barber = db.barbers.find((b) => b.id === id)
  const bal = commissionBalance(db, id)
  const owner = actor.role === 'owner'
  const { from, to } = periodOf(period)
  // Olhando um período que já passou, paga só até o fim dele; no atual, paga tudo o que está pendente.
  const upTo = to < today ? to : undefined
  const dueCents = pendingUpTo(db, id, upTo)
  const olderCents = pendingUpTo(db, id, addDays(from, -1))
  const payouts = db.payouts.filter((p) => p.barberId === id).sort((a, b) => b.at.localeCompare(a.at))
  const money = !owner || tab === 'money'
  return (
    <Sheet
      title={barber?.name ?? ''}
      onClose={onClose}
      footer={
        owner && money && dueCents > 0 ? (
          <Button
            variant="primary"
            block
            onClick={() => {
              if (attempt(() => exec(payCommissions, { barberId: id, method, upTo }), 'Comissão paga')) onClose()
            }}
          >
            Pagar {formatBRL(dueCents)}{upTo ? ` (até ${dayLabel(upTo)})` : ''}
          </Button>
        ) : undefined
      }
    >
      {owner && <Segmented value={tab} onChange={setTab} options={[{ value: 'money', label: 'Comissões' }, { value: 'access', label: 'Cadastro e acesso' }]} />}
      {money ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Pendente (total)" value={formatBRL(bal.pendingCents)} tone={bal.pendingCents < 0 ? 'bad' : 'warn'} />
            <Stat label="Já pago (total)" value={formatBRL(bal.paidCents)} />
          </div>
          {bal.pendingCents < 0 && <p className="text-sm text-muted">Saldo negativo por estorno de comissão já paga. Será abatido das próximas.</p>}
          <PeriodPicker period={period} today={today} onChange={setPeriod} />
          <Statement barberId={id} period={period} />
          {owner && dueCents > 0 && (
            <div className="space-y-2">
              <span className="block text-[13px] font-bold text-muted">Pagar por</span>
              <Chips value={method} onChange={setMethod} options={METHODS} />
              {olderCents !== 0 && (
                <p className="text-sm text-muted">
                  O pagamento de {formatBRL(dueCents)} {olderCents > 0 ? 'inclui' : 'já desconta'} {formatBRL(Math.abs(olderCents))} pendentes de antes de {dayLabel(from)}.
                </p>
              )}
            </div>
          )}
          {payouts.length > 0 && (
            <div>
              <span className="mb-1.5 block text-[13px] font-bold text-muted">Pagamentos recentes</span>
              <div className="divide-y divide-line/70 overflow-hidden rounded-xl bg-raised">
                {payouts.slice(0, 6).map((p) => <Row key={p.id} title={dayLabel(dateKey(p.at))} sub={METHOD_LABEL[p.method]} right={formatBRL(p.amountCents)} />)}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {barber && <StaffAccess barberId={id} name={barber.name} phone={barber.phone} initialEmail={barber.email} />}
          <Button block onClick={onEdit}>Editar cadastro</Button>
        </>
      )}
    </Sheet>
  )
}

export default function TeamPage() {
  const db = useDb()
  const actor = useActor()
  const owner = actor.role === 'owner'
  const [form, setForm] = useState<Barber | 'new' | null>(null)
  const [openId, setOpenId] = useState<ID | null>(null)
  const [openTab, setOpenTab] = useState<'money' | 'access'>('money')
  const open = (id: ID, tab: 'money' | 'access') => { setOpenTab(tab); setOpenId(id) }
  const today = dateKey(nowISO())
  const from = startOfMonth(today)
  const ranking = useMemo(() => barberRanking(db, from, today).filter((r) => db.barbers.find((b) => b.id === r.barberId)?.active), [db, from, today])
  const visible = owner ? ranking : ranking.filter((r) => r.barberId === actor.barberId)
  const top = ranking[0]?.revenueCents ?? 1

  return (
    <>
      <PageHeader
        back
        title="Equipe"
        sub="Produção do mês"
        action={owner ? <IconButton label="Novo profissional" className="bg-brass text-brass-ink" onClick={() => setForm('new')}><Plus size={21} /></IconButton> : undefined}
      />
      <div className="space-y-2 px-4">
        {visible.length === 0 && <Empty title="Nenhum profissional" sub="Cadastre a equipe para começar." />}
        {visible.map((r, i) => {
          const bal = commissionBalance(db, r.barberId)
          return (
            <button key={r.barberId} type="button" onClick={() => open(r.barberId, 'money')} className="block w-full text-left">
              <Card className="p-3.5 active:bg-raised">
                <div className="flex items-center gap-3">
                  <Avatar name={r.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      {owner && i === 0 && r.revenueCents > 0 && <Trophy size={15} className="text-brass" />}
                      <span className="truncate">{r.name}</span>
                    </div>
                    <div className="text-[13px] text-muted">{r.services} serviços · {r.clients} clientes · ocupação {formatBps(r.occupancyBps)}</div>
                  </div>
                  <div className="tnum text-right font-extrabold">{formatBRL(r.revenueCents)}</div>
                </div>
                <div className="mt-2.5"><Meter bps={(r.revenueCents / Math.max(1, top)) * 10000} /></div>
                <div className="mt-2 flex items-center justify-between text-[13px]">
                  <span className="text-muted">Ticket {formatBRL(r.ticketCents)}</span>
                  {bal.pendingCents !== 0 && <Badge tone={bal.pendingCents > 0 ? 'warn' : 'bad'}>A pagar {formatBRL(bal.pendingCents)}</Badge>}
                </div>
              </Card>
            </button>
          )
        })}
      </div>
      {owner && db.barbers.some((b) => !b.active) && (
        <Section title="Inativos">
          <List>{db.barbers.filter((b) => !b.active).map((b) => <Row key={b.id} title={b.name} onClick={() => setForm(b)} />)}</List>
        </Section>
      )}
      {openId && (
        <BarberSheet
          id={openId}
          initialTab={openTab}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setForm(db.barbers.find((b) => b.id === openId) ?? null)
            setOpenId(null)
          }}
        />
      )}
      {form && <BarberForm barber={form === 'new' ? undefined : form} onClose={() => setForm(null)} onCreated={(id) => open(id, 'access')} />}
    </>
  )
}
