import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, CheckCircle2, ClipboardList, Mic, Wrench } from 'lucide-react'
import { StatCard } from '../components/dashboard/StatCard'
import { JobCard } from '../components/jobs/JobCard'
import { Button, EmptyState, Notice, Spinner } from '../components/layout/ui'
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

  if (error) return <Notice action={<Button variant="secondary" className="min-h-10" onClick={load}>Retry</Button>}>{error}</Notice>
  if (!stats || !jobs) return <Spinner label="Loading your garage" />

  const hasDemo = jobs.some((j) => j.is_demo)
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-ink-soft">Welcome back</p>
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">{garage}</h1>

      <Link to="/speak" className="mb-5 flex items-center gap-4 rounded-2xl bg-brand p-5 text-white shadow-lg transition-colors hover:bg-brand-dark">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-white/20"><Mic size={32} /></span>
        <span>
          <span className="block text-xl font-extrabold">Speak a new job</span>
          <span className="block text-sm text-blue-100">Gujarati, Hindi, Hinglish or English - just say it.</span>
        </span>
      </Link>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Today" value={stats.today} icon={<CalendarDays size={20} />} tone="slate" />
        <StatCard label="Confirmed" value={stats.confirmed} icon={<ClipboardList size={20} />} tone="blue" />
        <StatCard label="In progress" value={stats.in_progress} icon={<Wrench size={20} />} tone="amber" />
        <StatCard label="Completed" value={stats.completed} icon={<CheckCircle2 size={20} />} tone="green" />
      </div>

      {hasDemo && <div className="mb-4"><Notice tone="info">Some jobs below are labelled <b>Demo</b> - sample data so you can try job history. Prices come from a demonstration price list.</Notice></div>}

      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-bold">Recent jobs</h2>
        <Link to="/jobs" className="text-sm font-semibold text-brand">See all</Link>
      </div>
      {jobs.length === 0 ? (
        <EmptyState icon={<Mic size={36} />} title="No jobs yet">
          Tap <b>Speak a new job</b> and say something like “Activa hai, number GJ 05 AB 1234, brake problem hai.” Confirmed jobs appear here.
        </EmptyState>
      ) : (
        <div className="space-y-3">{jobs.slice(0, 5).map((j) => <JobCard key={j.id} job={j} />)}</div>
      )}
    </div>
  )
}
