import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { BookOpen, ClipboardList, LayoutDashboard, Mic, Settings, ShieldCheck, WifiOff } from 'lucide-react'
import { api } from '../../services/api'

interface NavItem { to: string; label: string; short: string; icon: typeof Mic; end?: boolean }
const WORK: NavItem[] = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: LayoutDashboard, end: true },
  { to: '/speak', label: 'Speak a Job', short: 'Speak', icon: Mic },
  { to: '/jobs', label: 'All Jobs', short: 'Jobs', icon: ClipboardList },
  { to: '/vocabulary', label: 'Workshop Vocabulary', short: 'Words', icon: BookOpen },
]
const ACCOUNT: NavItem[] = [{ to: '/settings', label: 'Settings', short: 'Settings', icon: Settings }]
// There is no Customers entry on purpose: GarageBol does not collect customer names or phone numbers, so there is nothing to list.
const MOBILE: NavItem[] = [...WORK, ...ACCOUNT]

/** Shows a banner when the browser is offline or the API stops answering. */
function ConnectionBanner() {
  const [online, setOnline] = useState(navigator.onLine)
  const [backendUp, setBackendUp] = useState(true)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    let stopped = false
    const ping = () => api.health().then(() => !stopped && setBackendUp(true)).catch(() => !stopped && setBackendUp(false))
    void ping()
    const t = window.setInterval(ping, 15000)
    return () => { stopped = true; window.clearInterval(t); window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  if (online && backendUp) return null
  return (
    <div role="alert" className="flex items-center justify-center gap-2 bg-bad px-4 py-2 text-center text-sm font-semibold text-on-bad">
      <WifiOff size={16} />
      {!online ? 'You are offline. Saved jobs are safe; new jobs cannot be saved until you reconnect.' : 'Cannot reach the GarageBol server. Drafts are kept on this device.'}
    </div>
  )
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl shadow-card" />
      <div className="leading-tight">
        <div className="text-[17px] font-bold tracking-tight">GarageBol</div>
        {!compact && <div className="text-[11px] text-nav-ink/80">Your garage. Just speak.</div>}
      </div>
    </div>
  )
}

function SideLink({ to, label, icon: Icon, end }: NavItem) {
  return (
    <NavLink
      to={to} end={end}
      className={({ isActive }) => `group relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition duration-150 ${isActive ? 'bg-nav-2 text-white ring-1 ring-white/10' : 'text-nav-ink hover:bg-white/5 hover:text-white'}`}
    >
      {({ isActive }) => (
        <>
          <span aria-hidden className={`absolute inset-y-2 -left-4 w-1 rounded-r-full bg-[#5b88ff] transition-opacity ${isActive ? 'opacity-100' : 'opacity-0'}`} />
          <Icon size={18} aria-hidden className={isActive ? 'text-[#8fb0ff]' : 'opacity-80 group-hover:opacity-100'} /> {label}
        </>
      )}
    </NavLink>
  )
}

export default function AppShell() {
  return (
    <div className="min-h-screen md:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-on-brand">Skip to content</a>
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-nav px-4 py-5 text-white md:flex">
        <div className="mb-7 border-b border-white/10 px-1 pb-5"><Brand /></div>
        <nav aria-label="Primary" className="flex flex-col">
          <p className="t-label mb-2 px-3 text-[11px] text-nav-ink/55">Workshop</p>
          <div className="flex flex-col gap-1">{WORK.map((n) => <SideLink key={n.to} {...n} />)}</div>
          <p className="t-label mb-2 mt-6 px-3 text-[11px] text-nav-ink/55">Account</p>
          <div className="flex flex-col gap-1">{ACCOUNT.map((n) => <SideLink key={n.to} {...n} />)}</div>
        </nav>
        <div className="mt-auto flex gap-2.5 rounded-lg border border-white/10 bg-white/[.04] p-3 text-xs leading-relaxed text-nav-ink">
          <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>Nothing is saved until you confirm. Drafts stay on this device.</span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-nav px-4 py-2.5 text-white md:hidden"><Brand compact /></header>
        <main id="main" className="flex-1 px-4 pb-28 pt-5 sm:px-6 md:px-8 md:pb-12 md:pt-8 xl:px-10"><Outlet /></main>
      </div>
      <nav aria-label="Primary (mobile)" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] shadow-pop backdrop-blur md:hidden">
        {MOBILE.map(({ to, short, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition ${isActive ? 'text-brand' : 'text-ink-soft'}`}>
            {({ isActive }) => (
              <>
                {short === 'Speak'
                  ? <span className={`-mt-6 grid h-12 w-12 place-items-center rounded-full border-4 border-surface text-on-brand shadow-md transition ${isActive ? 'bg-brand-dark' : 'bg-brand'}`}><Icon size={22} /></span>
                  : <Icon size={20} />}
                {short}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
