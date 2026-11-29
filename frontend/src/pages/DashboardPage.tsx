import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, CheckCircle2, ClipboardList, Mic, Search, SlidersHorizontal, Wrench } from 'lucide-react'
import { StatCard } from '../components/dashboard/StatCard'
import { JobCard } from '../components/jobs/JobCard'
import { Button, EmptyState, ListSkeleton, Notice, Skeleton } from '../components/layout/ui'
import { api } from '../services/api'
import type { JobSummary, Stats } from '../types'

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [garage, setGarage] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    Promise.all([api.stats(), api.listJobs(), api.garage()])
      .then(([s, j, g]) => { setStats(s); setJobs(j); setGarage(g.name) })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(load, [load])

  if (error) return <Notice action={<Button variant="secondary" className="min-h-9" onClick={load}>Retry</Button>}>{error}</Notice>
  if (!stats || !jobs) {
    return (
      <div className="mx-auto max-w-4xl space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-56" /><Skeleton className="h-28 w-full" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        <ListSkeleton rows={3} />
      </div>
    )
  }

  const hasDemo = jobs.some((j) => j.is_demo)
  const open = jobs.filter((j) => j.status !== 'completed').length
  return (
    <div className="mx-auto max-w-4xl">
      <p className="text-sm text-ink-soft">Welcome back</p>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{garage}</h1>

      <Link to="/speak" className="group mb-5 flex items-center gap-4 rounded-xl border border-brand/30 bg-brand p-5 text-white transition hover:brightness-110">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white/15"><Mic size={28} /></span>
        <span className="flex-1">
          <span className="block text-lg font-semibold">Speak a new job</span>
          <span className="block text-sm text-white/80">Gujarati, Hindi, Hinglish or English - just say it.</span>
        </span>
        <ArrowRight className="transition group-hover:translate-x-1" />
      </Link>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Today" value={stats.today} icon={<CalendarDays size={18} />} tone="slate" />
        <StatCard label="Pending" value={stats.confirmed} icon={<ClipboardList size={18} />} tone="blue" />
        <StatCard label="In progress" value={stats.in_progress} icon={<Wrench size={18} />} tone="amber" />
        <StatCard label="Completed" value={stats.completed} icon={<CheckCircle2 size={18} />} tone="green" />
      </div>

      {hasDemo && <div className="mb-4"><Notice tone="info">Jobs labelled <b>Demo</b> are sample data so you can try history. Prices come from a demonstration price list.</Notice></div>}

      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <section aria-label="Recent jobs">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-soft">Recent activity</h2>
            <Link to="/jobs" className="text-sm font-medium text-brand">See all</Link>
          </div>
          {jobs.length === 0 ? (
            <EmptyState icon={<Mic size={22} />} title="No jobs yet">
              Tap <b>Speak a new job</b> and say something like “Activa hai, number GJ 05 AB 1234, brake problem hai.” Confirmed jobs appear here.
            </EmptyState>
          ) : (
            <div className="space-y-2">{jobs.slice(0, 5).map((j) => <JobCard key={j.id} job={j} />)}</div>
          )}
        </section>
        <section aria-label="Quick actions">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-ink-soft">Quick actions</h2>
          <div className="space-y-2">
            {[
              { to: '/speak', label: 'New job by voice', icon: Mic },
              { to: '/jobs', label: 'Search jobs & history', icon: Search },
              { to: '/settings', label: 'Language & speech engine', icon: SlidersHorizontal },
            ].map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="flex min-h-12 items-center gap-3 rounded-xl border border-line bg-panel px-4 text-sm font-medium transition hover:border-brand/50 hover:bg-panel-2">
                <Icon size={17} className="text-brand" /> {label}
              </Link>
            ))}
          </div>
          {open > 0 && <p className="mt-3 text-sm text-ink-soft">{open} job{open === 1 ? ' is' : 's are'} not completed yet.</p>}
        </section>
      </div>
    </div>
  )
}
