import { periodLabel, periodOf, shiftPeriod, switchPeriod, type Period } from '@/domain/time'
import type { DateKey } from '@/domain/types'
import { Button, Segmented } from './kit'

/** Escolha entre semana (segunda a domingo) e mês, com os botões de voltar e avançar. */
export function PeriodPicker({ period, today, onChange }: { period: Period; today: DateKey; onChange: (p: Period) => void }) {
  const { from, to } = periodOf(period)
  const week = period.mode === 'week'
  return (
    <div className="space-y-2">
      <Segmented
        value={period.mode}
        onChange={(mode) => onChange(switchPeriod(period, mode, today))}
        options={[{ value: 'week', label: 'Semana' }, { value: 'month', label: 'Mês' }]}
      />
      <div className="flex items-center gap-2">
        <Button className="px-4" aria-label={week ? 'Semana anterior' : 'Mês anterior'} onClick={() => onChange(shiftPeriod(period, -1))}>‹</Button>
        <div className="min-w-0 flex-1 text-center">
          <div className="truncate font-bold">{periodLabel(period)}</div>
          {from <= today && today <= to && <div className="text-xs text-muted">{week ? 'Esta semana' : 'Este mês'}</div>}
        </div>
        <Button className="px-4" aria-label={week ? 'Próxima semana' : 'Próximo mês'} disabled={to >= today} onClick={() => onChange(shiftPeriod(period, 1))}>›</Button>
      </div>
    </div>
  )
}
