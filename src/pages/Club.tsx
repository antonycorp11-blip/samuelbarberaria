import { waTemplates } from '@/domain/whatsapp'
import { WhatsAppButton } from '@/ui/whatsapp'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { exec, useDb } from '@/data/store'
import { METHOD_LABEL } from '@/domain/finance'
import { formatBps, formatBRL } from '@/domain/money'
import { cancelSubscription, firstMonthPrice, payCharge, planDaysLabel, subscribe, subscriptionMetrics, upsertPlan } from '@/domain/subscriptions'
import { brDate, weekdayNames } from '@/domain/time'
import type { ID, PaymentMethod, Plan, Subscription } from '@/domain/types'
import {
  attempt, Avatar, Badge, Button, Card, Chips, ConfirmSheet, Empty, Field, IconButton, Input, List, MoneyInput, PageHeader, PercentInput, Row, Section, Segmented, Sheet, Stat, Textarea, Toggle,
} from '@/ui/kit'
import { ClientPicker } from '@/ui/operations'

const METHODS = (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((value) => ({ value, label: METHOD_LABEL[value] }))

function PlanForm({ plan, onClose }: { plan?: Plan; onClose: () => void }) {
  const db = useDb()
  const [name, setName] = useState(plan?.name ?? '')
  const [price, setPrice] = useState(plan?.priceCents ?? 0)
  const [unlimited, setUnlimited] = useState(plan ? plan.visitsPerCycle === null : false)
  const [visits, setVisits] = useState(String(plan?.visitsPerCycle ?? 4))
  const [serviceIds, setServiceIds] = useState<ID[]>(plan?.serviceIds ?? [])
  const [discount, setDiscount] = useState(plan?.productDiscountBps ?? 1000)
  const [serviceDiscount, setServiceDiscount] = useState(plan?.serviceDiscountBps ?? 0)
  const [firstMonth, setFirstMonth] = useState(plan?.firstMonthPriceCents ?? 0)
  const [birthdayGift, setBirthdayGift] = useState(plan?.birthdayFreeService ?? false)
  const [referralGift, setReferralGift] = useState(plan?.referralFreeService ?? false)
  const [days, setDays] = useState<number[]>(plan?.allowedDays ?? [])
  const [benefits, setBenefits] = useState(plan?.benefits.join('\n') ?? '')
  const [active, setActive] = useState(plan?.active ?? true)
  const save = () => {
    const ok = attempt(
      () => exec(upsertPlan, {
        id: plan?.id, name, priceCents: price, visitsPerCycle: unlimited ? null : Number(visits), serviceIds, productDiscountBps: discount,
        serviceDiscountBps: serviceDiscount, firstMonthPriceCents: firstMonth > 0 ? firstMonth : null,
        birthdayFreeService: birthdayGift, referralFreeService: referralGift, allowedDays: days.length === 7 ? [] : [...days].sort((a, b) => a - b),
        benefits: benefits.split('\n').map((b) => b.trim()).filter(Boolean), active,
      }),
      'Plano salvo',
    )
    if (ok) onClose()
  }
  return (
    <Sheet title={plan ? 'Editar plano' : 'Novo plano'} onClose={onClose} footer={<Button variant="primary" block onClick={save}>Salvar</Button>}>
      <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Mensalidade"><MoneyInput value={price} onChange={setPrice} /></Field>
      <Field label="Preço do 1º mês" hint="Só nas assinaturas pelo link. Zero = mesmo valor da mensalidade.">
        <MoneyInput value={firstMonth} onChange={setFirstMonth} />
      </Field>
      <div>
        <span className="mb-1.5 block text-[13px] font-bold text-muted">Serviços inclusos</span>
        <Chips
          multi
          value={serviceIds}
          onChange={(id) => setServiceIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))}
          options={db.services.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))}
        />
      </div>
      <Toggle checked={unlimited} onChange={setUnlimited} label="Visitas ilimitadas" />
      {!unlimited && <Field label="Visitas por mês"><Input inputMode="numeric" value={visits} onChange={(e) => setVisits(e.target.value)} /></Field>}
      <div>
        <span className="mb-1.5 block text-[13px] font-bold text-muted">Dias em que o plano vale</span>
        <Chips
          multi
          value={days.map(String)}
          onChange={(d) => setDays((l) => (l.includes(Number(d)) ? l.filter((x) => x !== Number(d)) : [...l, Number(d)]))}
          options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: weekdayNames[d] as string }))}
        />
        <span className="mt-1 block text-[13px] text-muted">
          {days.length === 0 || days.length === 7 ? 'Nenhum marcado: vale todos os dias.' : 'Fora desses dias, o serviço sai avulso, com o desconto abaixo.'}
        </span>
      </div>
      <Field label="Desconto em serviços avulsos (%)" hint="Serviços fora do plano e os feitos fora dos dias do plano.">
        <PercentInput value={serviceDiscount} onChange={setServiceDiscount} />
      </Field>
      <Field label="Desconto em produtos (%)"><PercentInput value={discount} onChange={setDiscount} /></Field>
      <Toggle checked={birthdayGift} onChange={setBirthdayGift} label="Serviço grátis no aniversário" hint="No dia do aniversário, uma vez por ano" />
      <Toggle checked={referralGift} onChange={setReferralGift} label="Serviço grátis por indicação" hint="Para cada cliente novo que o assinante indicar" />
      <Field label="Benefícios" hint="Um por linha."><Textarea value={benefits} onChange={(e) => setBenefits(e.target.value)} /></Field>
      {plan && <Toggle checked={active} onChange={setActive} label="Disponível para novas assinaturas" />}
    </Sheet>
  )
}

function SubscribeSheet({ onClose }: { onClose: () => void }) {
  const db = useDb()
  const plans = db.plans.filter((p) => p.active)
  const [clientId, setClientId] = useState<ID | null>(null)
  const [planId, setPlanId] = useState<ID | null>(plans[0]?.id ?? null)
  const [method, setMethod] = useState<PaymentMethod | 'later'>('pix')
  const save = () => {
    const ok = attempt(
      () => exec(subscribe, { clientId: clientId as ID, planId: planId as ID, payWith: method === 'later' ? null : method }),
      'Assinatura criada',
    )
    if (ok) onClose()
  }
  return (
    <Sheet title="Nova assinatura" onClose={onClose} footer={<Button variant="primary" block disabled={!clientId || !planId} onClick={save}>Assinar</Button>}>
      <Field label="Cliente"><ClientPicker value={clientId} onChange={setClientId} /></Field>
      <div>
        <span className="mb-1.5 block text-[13px] font-bold text-muted">Plano</span>
        <Chips value={planId} onChange={setPlanId} options={plans.map((p) => ({ value: p.id, label: p.name, sub: formatBRL(p.priceCents) }))} />
      </div>
      <div>
        <span className="mb-1.5 block text-[13px] font-bold text-muted">Primeira mensalidade</span>
        <Chips value={method} onChange={setMethod} options={[...METHODS, { value: 'later' as const, label: 'Cobrar depois' }]} />
      </div>
    </Sheet>
  )
}

/** Como a mensalidade chega: cartão, Pix debitado sozinho, ou Pix que o cliente paga todo mês. */
function gatewayBadge(g: NonNullable<Subscription['gateway']>) {
  if (g.method !== 'pix') return <Badge tone="ok">Cartão automático</Badge>
  if (g.pixAutomatic === 'active') return <Badge tone="ok">Pix Automático</Badge>
  // O Asaas ofereceu, mas o cliente ainda não confirmou no banco: a oferta volta na próxima cobrança.
  if (g.pixAutomatic === 'offered') return <Badge tone="warn">Pix · falta autorizar</Badge>
  return <Badge tone="info">Pix mensal</Badge>
}

function ChargeSheet({ chargeId, onClose }: { chargeId: ID; onClose: () => void }) {
  const db = useDb()
  const [method, setMethod] = useState<PaymentMethod>('pix')
  const charge = db.charges.find((c) => c.id === chargeId)
  if (!charge) return null
  const automatic = db.subscriptions.find((s) => s.id === charge.subscriptionId)?.gateway
  if (automatic) {
    return (
      <Sheet title="Cobrança automática" onClose={onClose}>
        <p className="text-sm text-muted">
          {automatic.method !== 'pix'
            ? 'Esta mensalidade é cobrada no cartão pelo Asaas no vencimento. Ela é marcada como paga sozinha, assim que o pagamento for aprovado. Se o cartão recusar, a assinatura fica em atraso depois da tolerância configurada.'
            : automatic.pixAutomatic === 'active'
              ? 'Esta mensalidade é debitada pelo Pix Automático no vencimento e marcada como paga sozinha. Se o banco do cliente recusar, a equipe recebe um aviso e ela fica em aberto.'
              : automatic.pixAutomatic === 'offered'
                ? 'O cliente pagou pelo Pix mas ainda não autorizou o Pix Automático no banco. O Asaas envia o Pix do próximo mês por e-mail e oferece a autorização de novo: é só ele escanear o QR Code e confirmar quando o banco perguntar.'
                : 'O cliente não autorizou o Pix Automático, então o Asaas envia o Pix do mês por e-mail para ele pagar. Ela é marcada como paga sozinha quando o Pix cair.'}
        </p>
      </Sheet>
    )
  }
  return (
    <Sheet
      title="Receber mensalidade"
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          block
          onClick={() => {
            if (attempt(() => exec(payCharge, { chargeId, method }), 'Mensalidade recebida')) onClose()
          }}
        >
          Receber {formatBRL(charge.amountCents)}
        </Button>
      }
    >
      <p className="text-sm text-muted">Vencimento {brDate(charge.dueDate)}</p>
      <Chips value={method} onChange={setMethod} options={METHODS} />
    </Sheet>
  )
}

export default function ClubPage() {
  const db = useDb()
  const [tab, setTab] = useState<'members' | 'charges' | 'plans'>('members')
  const [plan, setPlan] = useState<Plan | 'new' | null>(null)
  const [adding, setAdding] = useState(false)
  const [chargeId, setChargeId] = useState<ID | null>(null)
  const [cancelId, setCancelId] = useState<ID | null>(null)
  const m = subscriptionMetrics(db)
  const clubInvite = `Conheça o clube da ${db.settings.shopName} 👑\n\nVisual sempre em dia com mensalidade fixa e cobrança automática no Pix ou no cartão:\n👉 ${location.origin}/clube`
  const members = db.subscriptions.filter((s) => s.status !== 'cancelled')
  const open = db.charges.filter((c) => c.status === 'pending').sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const clientOf = (subscriptionId: ID) => {
    const s = db.subscriptions.find((x) => x.id === subscriptionId)
    return db.clients.find((c) => c.id === s?.clientId)
  }
  const nameOf = (subscriptionId: ID) => {
    const s = db.subscriptions.find((x) => x.id === subscriptionId)
    return db.clients.find((c) => c.id === s?.clientId)?.name ?? ''
  }
  return (
    <>
      <PageHeader
        back
        title="Clube"
        sub="Assinaturas mensais"
        action={<IconButton label="Nova assinatura" className="bg-brass text-brass-ink" onClick={() => setAdding(true)}><Plus size={21} /></IconButton>}
      />
      <div className="grid grid-cols-2 gap-2 px-4">
        <Stat label="Receita recorrente" value={formatBRL(m.mrrCents)} hint="Por mês" tone="ok" />
        <Stat label="Assinantes ativos" value={String(m.activeCount)} hint={m.pastDueCount ? `${m.pastDueCount} em atraso` : 'Nenhum em atraso'} />
      </div>
      <div className="px-4 pt-2">
        <Card className="space-y-2 p-3.5">
          <div className="text-sm font-bold">Assinatura online com cartão</div>
          <p className="text-[13px] text-muted">Envie o link: o cliente escolhe o plano e cadastra o cartão no Asaas, sem precisar criar conta. A cobrança se repete todo mês sozinha.</p>
          <a href={`https://wa.me/?text=${encodeURIComponent(clubInvite)}`} target="_blank" rel="noreferrer" className="block">
            <Button variant="primary" block tabIndex={-1}>Enviar link no WhatsApp</Button>
          </a>
        </Card>
      </div>
      <div className="px-4 pt-3">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[{ value: 'members', label: 'Assinantes' }, { value: 'charges', label: `Cobranças (${open.length})` }, { value: 'plans', label: 'Planos' }]}
        />
      </div>

      {tab === 'members' && (
        <div className="px-4 pt-3">
          {members.length === 0 ? <Empty title="Nenhum assinante ainda" /> : (
            <List>
              {members.map((s) => {
                const client = db.clients.find((c) => c.id === s.clientId)
                const p = db.plans.find((x) => x.id === s.planId)
                return (
                  <Row
                    key={s.id}
                    left={<Avatar name={client?.name ?? '?'} />}
                    title={client?.name}
                    sub={`${p?.name} · ${p?.visitsPerCycle === null ? `${s.usedVisits} visitas` : `${s.usedVisits}/${p?.visitsPerCycle}`} · ${s.autoRenew ? 'renova' : 'termina'} ${brDate(s.periodEnd).slice(0, 5)}`}
                    right={
                      s.status === 'pending' ? <Badge tone="info">Aguardando pagamento</Badge>
                        : s.status === 'past_due' ? <Badge tone="bad">Em atraso</Badge>
                        : !s.autoRenew ? <Badge tone="warn">Encerrando</Badge>
                        : s.gateway ? gatewayBadge(s.gateway)
                        : <Badge tone="ok">Ativa</Badge>
                    }
                    onClick={() => setCancelId(s.id)}
                  />
                )
              })}
            </List>
          )}
        </div>
      )}

      {tab === 'charges' && (
        <div className="px-4 pt-3">
          {open.length === 0 ? <Empty title="Nenhuma cobrança em aberto" /> : (
            <List>
              {open.map((c) => {
                const client = clientOf(c.subscriptionId)
                return (
                  <Row
                    key={c.id}
                    title={nameOf(c.subscriptionId)}
                    sub={`Vence ${brDate(c.dueDate)} · ${formatBRL(c.amountCents)}`}
                    onClick={() => setChargeId(c.id)}
                    action={client?.phone ? <WhatsAppButton compact phone={client.phone} text={waTemplates.charge(db, client, c.amountCents)} /> : undefined}
                  />
                )
              })}
            </List>
          )}
          <Card className="mt-2 p-3.5 text-sm text-muted">
            Assinaturas no cartão ou no Pix pelo Asaas se quitam sozinhas. As cobranças das assinaturas feitas no balcão são confirmadas aqui.
          </Card>
        </div>
      )}

      {tab === 'plans' && (
        <Section title="Planos" action={<Button variant="link" className="min-h-8 px-1 text-sm" onClick={() => setPlan('new')}>Novo plano</Button>}>
          {db.plans.length === 0 ? <Empty title="Crie o primeiro plano" /> : (
            <div className="space-y-2">
              {db.plans.map((p) => (
                <button key={p.id} type="button" className="block w-full text-left" onClick={() => setPlan(p)}>
                  <Card className="p-3.5 active:bg-raised">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-bold">{p.name}{!p.active && ' (inativo)'}</span>
                      <span className="tnum font-extrabold text-brass">{formatBRL(p.priceCents)}</span>
                    </div>
                    <div className="mt-1 text-[13px] text-muted">
                      {[
                        firstMonthPrice(p) < p.priceCents ? `1º mês ${formatBRL(firstMonthPrice(p))}` : null,
                        planDaysLabel(p) ?? 'todos os dias',
                        p.visitsPerCycle === null ? 'ilimitado' : `${p.visitsPerCycle} visitas/mês`,
                        p.serviceDiscountBps ? `${formatBps(p.serviceDiscountBps)} em avulsos` : null,
                        p.productDiscountBps ? `${formatBps(p.productDiscountBps)} em produtos` : null,
                        p.birthdayFreeService ? 'brinde no aniversário' : null,
                        p.referralFreeService ? 'grátis por indicação' : null,
                      ].filter(Boolean).join(' · ')}
                    </div>
                    {p.benefits.length > 0 && <div className="mt-1 text-[13px] text-muted">{p.benefits.join(' · ')}</div>}
                  </Card>
                </button>
              ))}
            </div>
          )}
        </Section>
      )}

      {plan && <PlanForm plan={plan === 'new' ? undefined : plan} onClose={() => setPlan(null)} />}
      {adding && <SubscribeSheet onClose={() => setAdding(false)} />}
      {chargeId && <ChargeSheet chargeId={chargeId} onClose={() => setChargeId(null)} />}
      {cancelId && (
        <ConfirmSheet
          title="Cancelar assinatura?"
          text="O cliente mantém os benefícios até o fim do período pago e não é cobrado de novo."
          confirm="Cancelar assinatura"
          danger
          onClose={() => setCancelId(null)}
          onConfirm={() => {
            if (attempt(() => exec(cancelSubscription, { id: cancelId }), 'Assinatura cancelada')) setCancelId(null)
          }}
        />
      )}
    </>
  )
}
