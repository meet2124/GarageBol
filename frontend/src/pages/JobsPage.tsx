import { useEffect, useState } from 'react'
import { SearchX, Search } from 'lucide-react'
import { JobCard } from '../components/jobs/JobCard'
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

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Jobs & history" subtitle="Search by registration number, model or status." />
      <div className="relative mb-3">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search jobs"
          placeholder="GJ 05 AB 1234, Activa…"
          className={`${inputClass} pl-10`}
        />
      </div>
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Chip key={f.value} aria-pressed={status === f.value} active={status === f.value} onClick={() => setStatus(f.value)}>{f.label}</Chip>
        ))}
      </div>
      {error ? <Notice>{error}</Notice> : jobs === null ? <ListSkeleton /> : jobs.length === 0 ? (
        <EmptyState icon={<SearchX size={36} />} title={q || status ? 'No matching jobs' : 'No jobs yet'}>
          {q || status ? 'Try a different registration number, model or status.' : 'Jobs you confirm by voice will be listed here.'}
        </EmptyState>
      ) : (
        <div className="space-y-2">{jobs.map((j) => <JobCard key={j.id} job={j} />)}</div>
      )}
    </div>
  )
}
