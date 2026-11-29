import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { JobSummary } from '../../types'
import { formatDateTime, formatRegistration } from '../../utils/format'
import { DemoBadge, StatusBadge } from '../layout/ui'

export function JobCard({ job }: { job: JobSummary }) {
  return (
    <Link to={`/jobs/${job.id}`} className="group flex items-center gap-3 rounded-xl border border-line bg-panel p-3.5 transition hover:border-brand/50 hover:bg-panel-2 sm:p-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="plate text-base font-semibold">{formatRegistration(job.vehicle_number)}</span>
          <StatusBadge status={job.status} />
          {job.is_demo && <DemoBadge />}
        </div>
        <p className="mt-1 truncate text-sm text-ink-soft"><span className="font-medium text-ink">{job.vehicle_model ?? 'Model not recorded'}</span> · {job.summary}</p>
        <p className="mt-0.5 text-xs text-ink-soft">{job.job_number} · {formatDateTime(job.created_at)}</p>
      </div>
      <ChevronRight size={18} className="shrink-0 text-ink-soft transition group-hover:translate-x-0.5" />
    </Link>
  )
}
