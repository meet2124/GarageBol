import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { ClipboardList, Home, Mic, Settings, WifiOff } from 'lucide-react'
import { api } from '../../services/api'

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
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

export default function AppShell() {
  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden w-60 shrink-0 flex-col gap-1 bg-ink p-4 text-white md:flex">
        <div className="mb-6 flex items-center gap-2 px-2 pt-2">
          <img src="/icon.svg" alt="" className="h-9 w-9" />
          <div>
            <div className="text-lg font-extrabold leading-tight">GarageBol</div>
            <div className="text-xs text-blue-200">Your garage. Just speak.</div>
          </div>
        </div>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-xl px-3 font-semibold ${isActive ? 'bg-white/15' : 'text-blue-100 hover:bg-white/10'}`}>
            <Icon size={20} /> {label}
          </NavLink>
        ))}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <header className="flex items-center gap-2 bg-ink px-4 py-3 text-white md:hidden">
          <img src="/icon.svg" alt="" className="h-8 w-8" />
          <span className="text-lg font-extrabold">GarageBol</span>
        </header>
        <main className="flex-1 px-4 pb-28 pt-5 sm:px-6 md:pb-10 md:pt-8"><Outlet /></main>
      </div>
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? 'text-brand' : 'text-ink-soft'}`}>
            <Icon size={22} /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
