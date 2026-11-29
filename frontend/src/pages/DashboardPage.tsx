import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, CalendarDays, CheckCircle2, ClipboardList, IndianRupee, Mic, Search, Wrench } from 'lucide-react'
import { StatCard } from '../components/dashboard/StatCard'
import { JobCard } from '../components/jobs/JobCard'
import { Button, EmptyState, IconTile, InlineNote, ListSkeleton, Notice, Skeleton } from '../components/layout/ui'
import { api } from '../services/api'
import type { JobSummary, Stats } from '../types'
import { rupees } from '../utils/format'

const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
const today = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })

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

  if (error) return <Notice action={<Button variant="secondary" size="sm" onClick={load}>Retry</Button>}>{error}</Notice>
  if (!stats || !jobs) {
    return (
      <div className="page space-y-4" aria-busy="true" aria-label="Loading dashboard">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
        <ListSkeleton rows={3} />
      </div>
    )
  }

  const hasDemo = jobs.some((j) => j.is_demo)
  const open = jobs.filter((j) => j.status !== 'completed')
  const hasRevenue = typeof stats.revenue === 'number'
  return (
    <div className="page">
      {/* Hero: who you are, what day it is, and the one thing a mechanic does most. */}
      <section aria-label="Welcome" className="mb-4 flex flex-col gap-4 rounded-2xl bg-brand px-5 py-5 text-on-brand shadow-card sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-6">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-on-brand/80">{greeting()} · {today()}</p>
          <h1 className="mt-0.5 text-[1.75rem] font-bold leading-9 tracking-tight">{garage}</h1>
          <p className="mt-1 max-w-md text-[14px] text-on-brand/85">Your garage. Just speak - say the vehicle number and the work, and I will write it up.</p>
        </div>
        <Link to="/speak" className="group inline-flex min-h-12 shrink-0 items-center justify-center gap-3 rounded-xl bg-white px-5 text-[15px] font-semibold text-brand-dark shadow-card transition duration-150 hover:bg-white/95 active:scale-[.98]">
          <Mic size={19} aria-hidden /> Speak a new job <ArrowRight size={17} className="transition group-hover:translate-x-1" aria-hidden />
        </Link>
      </section>

      <section aria-label="Overview" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Today" value={stats.today} icon={<CalendarDays size={20} />} tone="slate" hint="jobs created today" />
        <StatCard label="Pending" value={stats.confirmed} icon={<ClipboardList size={20} />} tone="blue" hint="confirmed, not started" />
        <StatCard label="In progress" value={stats.in_progress} icon={<Wrench size={20} />} tone="amber" hint="being worked on" />
        <StatCard label="Completed" value={stats.completed} icon={<CheckCircle2 size={20} />} tone="green" hint="finished jobs" />
      </section>

      {/* Revenue is shown ONLY when it is real: completed, non-demo, fully priced jobs at the garage's own prices. Otherwise say why not. */}
      <section aria-label="Revenue" className="mb-6">
        {hasRevenue ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-2xl border border-line bg-panel px-5 py-3.5 shadow-card">
            <span className="flex items-center gap-2 text-ink-soft"><IconTile tone="ok"><IndianRupee size={16} /></IconTile><span className="t-label">Revenue</span></span>
            <span className="text-[1.5rem] font-bold tabular-nums">{rupees(stats.revenue)}</span>
            <span className="t-small text-ink-soft">From {stats.revenue_jobs} completed, fully priced job{stats.revenue_jobs === 1 ? '' : 's'}, at your own prices.</span>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line bg-panel/60 px-4 py-3">
            <IconTile tone="neutral"><IndianRupee size={16} /></IconTile>
            <div className="min-w-0">
              <p className="text-sm font-semibold">Revenue</p>
              <p className="t-small text-ink-soft">{stats.revenue_note ?? 'Revenue appears here once completed jobs are priced.'}</p>
            </div>
          </div>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Recent jobs" className="overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
          <div className="flex items-center justify-between border-b border-line px-4 py-3.5 sm:px-5">
            <h2 className="t-heading">Recent activity</h2>
            <Link to="/jobs" className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">See all jobs <ArrowRight size={14} aria-hidden /></Link>
          </div>
          {jobs.length === 0 ? (
            <div className="p-4"><EmptyState icon={<Mic size={22} />} title="No jobs yet" action={<Link to="/speak" className="inline-flex min-h-11 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-on-brand hover:bg-brand-dark">Speak your first job</Link>}>
              Say something like “Activa hai, number GJ 05 AB 1234, brake problem hai.” Confirmed jobs appear here.
            </EmptyState></div>
          ) : (
            <div className="divide-y divide-line">{jobs.slice(0, 5).map((j) => <JobCard key={j.id} job={j} compact />)}</div>
          )}
          {hasDemo && <div className="border-t border-line bg-panel-2/50 px-4 py-2.5 sm:px-5"><InlineNote>Jobs labelled <b>Demo</b> are sample data so you can try history. Prices come from a demonstration price list.</InlineNote></div>}
        </section>
        <section aria-label="Quick actions" className="rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5">
          <h2 className="t-heading mb-3">Quick actions</h2>
          <div className="space-y-2">
            {[
              { to: '/speak', label: 'New job by voice', hint: 'Speak and confirm', icon: Mic },
              { to: '/jobs', label: 'Search jobs & history', hint: 'By registration or model', icon: Search },
              { to: '/vocabulary', label: 'Teach GarageBol a word', hint: 'Parts, services, models', icon: BookOpen },
            ].map(({ to, label, hint, icon: Icon }) => (
              <Link key={to} to={to} className="group flex min-h-14 items-center gap-3 rounded-xl border border-line bg-panel px-3.5 transition duration-150 hover:border-brand/50 hover:bg-brand-soft/40">
                <IconTile><Icon size={17} /></IconTile>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{label}</span><span className="t-small block text-ink-soft">{hint}</span></span>
                <ArrowRight size={15} className="shrink-0 text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand" aria-hidden />
              </Link>
            ))}
          </div>
          {open.length > 0 && <p className="t-small mt-4 border-t border-line pt-3 text-ink-soft">{open.length} job{open.length === 1 ? ' is' : 's are'} not completed yet.</p>}
        </section>
      </div>
    </div>
  )
}
