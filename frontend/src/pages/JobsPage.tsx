import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mic, Search, SearchX, X } from 'lucide-react'
import { JobCard, JobListHeader } from '../components/jobs/JobCard'
import { Chip, EmptyState, inputClass, ListSkeleton, Notice, PageHeader } from '../components/layout/ui'
import { api } from '../services/api'
import type { JobStatus, JobSummary } from '../types'

const FILTERS: { value: '' | JobStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
]

export default function JobsPage() {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'' | JobStatus>('')
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => {
      setError(null)
      api.listJobs(q, status).then(setJobs).catch((e: Error) => setError(e.message))
    }, 250)
    return () => window.clearTimeout(t)
  }, [q, status])

  const filtered = !!q || !!status
  return (
    <div className="page">
      <PageHeader
        crumbs={[{ label: 'Workshop' }, { label: 'All jobs' }]}
        title="All jobs"
        subtitle="Search by registration number, model or status. Open a job to see its repair history."
        action={<Link to="/speak" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-on-brand shadow-card transition hover:bg-brand-dark"><Mic size={16} /> Speak a job</Link>}
      />
      <div className="mb-3 grid gap-2.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" placeholder="GJ 05 AB 1234, Activa…" className={`${inputClass} pl-10 pr-10`} />
          {q && (
            <button aria-label="Clear search" onClick={() => setQ('')} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-ink-soft transition hover:bg-panel-2 hover:text-ink"><X size={15} /></button>
          )}
        </div>
        <div role="group" aria-label="Filter by status" className="flex gap-1.5 overflow-x-auto pb-0.5">
          {FILTERS.map((f) => (
            <Chip key={f.value} aria-pressed={status === f.value} active={status === f.value} onClick={() => setStatus(f.value)} className="shrink-0">{f.label}</Chip>
          ))}
        </div>
      </div>

      {error ? <Notice>{error}</Notice> : jobs === null ? <ListSkeleton /> : jobs.length === 0 ? (
        <EmptyState icon={<SearchX size={30} />} title={filtered ? 'No matching jobs' : 'No jobs yet'}
          action={filtered ? <button className="text-sm font-medium text-brand hover:underline" onClick={() => { setQ(''); setStatus('') }}>Clear search and filters</button> : undefined}>
          {filtered ? 'Try a different registration number, model or status.' : 'Jobs you confirm by voice will be listed here.'}
        </EmptyState>
      ) : (
        <>
          <p role="status" aria-live="polite" className="t-small mb-2 text-ink-soft">{jobs.length} job{jobs.length === 1 ? '' : 's'}{filtered ? ' match' : ''}</p>
          <div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
            <JobListHeader />
            <div className="divide-y divide-line">{jobs.map((j) => <JobCard key={j.id} job={j} />)}</div>
          </div>
        </>
      )}
    </div>
  )
}
