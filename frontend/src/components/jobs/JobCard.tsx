import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { JobSummary } from '../../types'
import { formatDateTime, formatRegistration } from '../../utils/format'
import { StatusBadge } from '../layout/ui'

export function JobCard({ job }: { job: JobSummary }) {
  return (
    <Link to={`/jobs/${job.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm transition-colors hover:bg-slate-50">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-extrabold tracking-wide">{formatRegistration(job.vehicle_number)}</span>
          <StatusBadge status={job.status} />
          {job.is_demo && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-ink-soft">Demo</span>}
        </div>
        <p className="mt-0.5 truncate text-sm text-ink-soft">{job.vehicle_model ?? 'Model not recorded'} · {job.summary}</p>
        <p className="mt-0.5 text-xs text-ink-soft">{job.job_number} · {formatDateTime(job.created_at)}</p>
      </div>
      <ChevronRight className="shrink-0 text-ink-soft" />
    </Link>
  )
}
