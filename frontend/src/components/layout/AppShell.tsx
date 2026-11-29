import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { ClipboardList, LayoutDashboard, Mic, Settings, WifiOff } from 'lucide-react'
import { api } from '../../services/api'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/speak', label: 'Speak', icon: Mic },
  { to: '/jobs', label: 'Jobs', icon: ClipboardList },
  { to: '/settings', label: 'Settings', icon: Settings },
]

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
    <div role="alert" className="flex items-center justify-center gap-2 bg-bad px-4 py-2 text-center text-sm font-semibold text-white">
      <WifiOff size={16} />
      {!online ? 'You are offline. Saved jobs are safe; new jobs cannot be saved until you reconnect.' : 'Cannot reach the GarageBol server. Drafts are kept on this device.'}
    </div>
  )
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">GarageBol</div>
        {!compact && <div className="text-[11px] text-nav-ink">Your garage. Just speak.</div>}
      </div>
    </div>
  )
}

export default function AppShell() {
  return (
    <div className="min-h-screen md:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-white">Skip to content</a>
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col gap-0.5 bg-nav p-3 text-white md:flex">
        <div className="mb-5 px-2 pt-2"><Brand /></div>
        <nav aria-label="Primary" className="flex flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition ${isActive ? 'bg-white/10 text-white' : 'text-nav-ink hover:bg-white/5 hover:text-white'}`}>
              <Icon size={17} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-lg border border-white/10 p-3 text-xs text-nav-ink">
          Nothing is saved until you confirm. Drafts stay on this device.
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-nav px-4 py-2.5 text-white md:hidden"><Brand compact /></header>
        <main id="main" className="flex-1 px-4 pb-28 pt-5 sm:px-6 md:pb-10 md:pt-8"><Outlet /></main>
      </div>
      <nav aria-label="Primary (mobile)" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-brand' : 'text-ink-soft'}`}>
            {({ isActive }) => (
              <>
                {label === 'Speak'
                  ? <span className={`-mt-6 grid h-12 w-12 place-items-center rounded-full border-4 border-surface text-white shadow-md ${isActive ? 'bg-brand-dark' : 'bg-brand'}`}><Icon size={22} /></span>
                  : <Icon size={20} />}
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
