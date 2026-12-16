import { CalendarDays, Home, Plus, Users, LayoutGrid } from 'lucide-react'
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useActor, useReady, useSession } from '@/data/store'
import { isTeamDevice, markTeamDevice } from '@/integrations/clientAccount'
import { linkTeamDevice } from '@/integrations/push'
import AgendaPage from '@/pages/Agenda'
import ClientDetailPage from '@/pages/ClientDetail'
import ClientsPage from '@/pages/Clients'
import ChangelogPage from '@/pages/Changelog'
import ClientHomePage from '@/pages/ClientHome'
import ClubPage from '@/pages/Club'
import FeesPage from '@/pages/Fees'
import ServiceQrPage from '@/pages/ServiceQr'
import FinancePage from '@/pages/Finance'
import HomePage from '@/pages/Home'
import LoginPage from '@/pages/Login'
import MarketingPage from '@/pages/Marketing'
import MorePage from '@/pages/More'
import NotificationsPage from '@/pages/Notifications'
import PublicBookingPage from '@/pages/PublicBooking'
import PublicCancelPage from '@/pages/PublicCancel'
import PublicClubPage from '@/pages/PublicClub'
import ReportsPage from '@/pages/Reports'
import SettingsPage from '@/pages/Settings'
import StockPage from '@/pages/Stock'
import TeamPage from '@/pages/Team'
import { Button, cx, Sheet, Toasts, useAnySheetOpen } from '@/ui/kit'
import { installDiagnostics } from '@/integrations/diagnostics'
import { FailurePanel, showFailure } from '@/ui/failure'
import { ChangelogEntries, markChangelogSeen, useUnseenChangelog } from '@/ui/changelog'
import { BlockSheet, BookingSheet, CheckoutSheet, QuickActions } from '@/ui/operations'

function Tab({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Home; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx('flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-bold', isActive ? 'text-brass' : 'text-muted')
      }
    >
      <Icon size={22} />
      {label}
    </NavLink>
  )
}

function Shell() {
  useEffect(() => {
    markTeamDevice()
    void linkTeamDevice().catch(() => {})
  }, [])
  const [panel, setPanel] = useState<'menu' | 'booking' | 'fitin' | 'sale' | 'block' | null>(null)
  const [showChangelog, setShowChangelog] = useState(true)
  const [noticeReady, setNoticeReady] = useState(false)
  const sheetOpen = useAnySheetOpen()
  const unseenChanges = useUnseenChangelog()
  const location = useLocation()
  useEffect(() => {
    const timer = window.setTimeout(() => setNoticeReady(true), 0)
    return () => window.clearTimeout(timer)
  }, [])
  const noticeOpen = noticeReady && showChangelog && unseenChanges.length > 0 && panel === null && !sheetOpen
  return (
    <div className="mx-auto min-h-dvh max-w-2xl">
      <main key={location.pathname} inert={noticeOpen} className="pb-nav anim-fade"><Outlet /></main>
      <nav aria-label="Principal" inert={noticeOpen} className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-2xl items-center px-2 pt-1">
          <Tab to="/" label="Início" icon={Home} end />
          <Tab to="/agenda" label="Agenda" icon={CalendarDays} />
          <div className="flex flex-1 justify-center">
            <button
              type="button"
              aria-label="Nova ação"
              onClick={() => { if (!noticeOpen) setPanel('menu') }}
              className="grid size-13 place-items-center rounded-2xl bg-brass text-brass-ink shadow-lg shadow-brass/20 active:brightness-90"
            >
              <Plus size={26} strokeWidth={2.6} />
            </button>
          </div>
          <Tab to="/clientes" label="Clientes" icon={Users} />
          <Tab to="/mais" label="Mais" icon={LayoutGrid} />
        </div>
      </nav>
      {panel === 'menu' && <QuickActions onClose={() => setPanel(null)} onPick={setPanel} />}
      {panel === 'booking' && <BookingSheet onClose={() => setPanel(null)} />}
      {panel === 'fitin' && <BookingSheet initial={{ fitIn: true }} onClose={() => setPanel(null)} />}
      {panel === 'sale' && <CheckoutSheet onClose={() => setPanel(null)} />}
      {panel === 'block' && <BlockSheet onClose={() => setPanel(null)} />}
      {noticeOpen && (
        <Sheet
          title="Novidades"
          onClose={() => { markChangelogSeen(); setShowChangelog(false) }}
          footer={<Button variant="primary" block onClick={() => { markChangelogSeen(); setShowChangelog(false) }}>Entendi</Button>}
        >
          <ChangelogEntries entries={unseenChanges} />
        </Sheet>
      )}
    </div>
  )
}

function OwnerOnly({ children }: { children: ReactNode }) {
  return useActor().role === 'owner' ? children : <Navigate to="/" replace />
}

/** Entrada da equipe por link direto: quem já está logado vai para o início. */
function TeamLogin() {
  return useSession() ? <Navigate to="/" replace /> : <LoginPage />
}

function Private() {
  const session = useSession()
  const ready = useReady()
  // Sem login: só o celular da equipe vê a tela de entrar. Cliente (ou app salvo pelo link) vai para a área do cliente.
  if (!session) return isTeamDevice() ? <LoginPage /> : <Navigate to="/cliente" replace />
  if (!ready) return <div className="grid min-h-dvh place-items-center text-sm text-muted">Abrindo…</div>
  return <Shell />
}

class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    showFailure({ error, action: 'render', component: info.componentStack?.trim().split('\n')[0], reload: true })
  }
  render() {
    if (this.state.failed) return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-semibold">Esta tela não abriu direito.</p>
        <button type="button" onClick={() => location.reload()} className="min-h-12 rounded-xl bg-brass px-5 font-bold text-brass-ink">Tentar de novo</button>
      </div>
    )
    return this.props.children
  }
}

export default function App() {
  useEffect(() => installDiagnostics((error, action) => { showFailure({ error, action }) }), [])
  return (
    <>
      <RouteErrorBoundary><Routes>
        <Route path="/agendar" element={<PublicBookingPage />} />
        <Route path="/agendar/cancelar" element={<PublicCancelPage />} />
        <Route path="/clube/*" element={<PublicClubPage />} />
        <Route path="/cliente" element={<ClientHomePage />} />
        <Route path="/entrar" element={<TeamLogin />} />
        <Route element={<Private />}>
          <Route index element={<HomePage />} />
          <Route path="agenda" element={<AgendaPage />} />
          <Route path="clientes" element={<ClientsPage />} />
          <Route path="clientes/:id" element={<ClientDetailPage />} />
          <Route path="mais" element={<MorePage />} />
          <Route path="novidades" element={<ChangelogPage />} />
          <Route path="equipe" element={<TeamPage />} />
          <Route path="financeiro" element={<OwnerOnly><FinancePage /></OwnerOnly>} />
          <Route path="estoque" element={<OwnerOnly><StockPage /></OwnerOnly>} />
          <Route path="assinaturas" element={<OwnerOnly><ClubPage /></OwnerOnly>} />
          <Route path="taxas" element={<OwnerOnly><FeesPage /></OwnerOnly>} />
          <Route path="qr-servicos" element={<OwnerOnly><ServiceQrPage /></OwnerOnly>} />
          <Route path="marketing" element={<OwnerOnly><MarketingPage /></OwnerOnly>} />
          <Route path="relatorios" element={<OwnerOnly><ReportsPage /></OwnerOnly>} />
          <Route path="config" element={<SettingsPage />} />
          <Route path="notificacoes" element={<OwnerOnly><NotificationsPage /></OwnerOnly>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes></RouteErrorBoundary>
      <Toasts />
      <FailurePanel />
    </>
  )
}
