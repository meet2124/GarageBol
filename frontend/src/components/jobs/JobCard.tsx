import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { JobSummary } from '../../types'
import { formatDateTime, formatRegistration } from '../../utils/format'
import { DemoBadge, StatusBadge } from '../layout/ui'

/** Shared column template so the list header lines up with every row (phones and tablets stack the same cells instead). */
export const JOB_GRID = 'lg:grid-cols-[11.5rem_minmax(0,1fr)_8rem_9.5rem_1rem]'

/**
 * One job. A stacked row on phones and tablets, an aligned table row from `lg` up (below that the sidebar leaves too little
 * width for columns) - same markup, so nothing is rendered twice. Rows are meant to sit inside a divided list container,
 * so they carry no border of their own. `compact` keeps the stacked layout at every width (narrow columns such as the
 * dashboard's recent activity).
 */
export function JobCard({ job, compact = false }: { job: JobSummary; compact?: boolean }) {
  const lg = (cls: string) => (compact ? '' : cls) // table-row classes only apply when not compact
  return (
    <Link
      to={`/jobs/${job.id}`}
      className={`group relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3.5 transition duration-150 hover:bg-brand-soft/40 focus-visible:z-10 focus-visible:bg-brand-soft/40 focus-visible:outline-offset-[-2px] sm:px-5 ${lg(`lg:py-3 ${JOB_GRID}`)}`}
    >
      <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      <span className={`flex min-w-0 flex-wrap items-center gap-2 ${lg('lg:col-start-1')}`}>
        <span className="plate whitespace-nowrap rounded-md border border-line bg-panel-2 px-2 py-0.5 text-[15px] font-bold">{formatRegistration(job.vehicle_number)}</span>
        {job.is_demo && <DemoBadge />}
      </span>
      <span className={`justify-self-end ${lg('lg:col-start-3 lg:row-start-1 lg:justify-self-start')}`}><StatusBadge status={job.status} /></span>
      <span className={`col-span-2 min-w-0 ${lg('lg:col-span-1 lg:col-start-2 lg:row-start-1')}`}>
        <span className="block truncate text-sm"><span className="font-semibold">{job.vehicle_model ?? 'Model not recorded'}</span><span className="text-ink-soft"> · {job.summary}</span></span>
        <span className={`t-small block text-ink-soft ${lg('lg:hidden')}`}>{job.job_number}</span>
      </span>
      <span className={`t-small col-span-2 text-ink-soft ${lg('lg:col-span-1 lg:col-start-4 lg:row-start-1')}`}>
        <span className={`plate hidden text-ink ${lg('lg:block')}`}>{job.job_number}</span>
        {formatDateTime(job.created_at)}
      </span>
      <ChevronRight size={18} className={`hidden shrink-0 text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand ${lg('lg:col-start-5 lg:row-start-1 lg:block')}`} aria-hidden />
    </Link>
  )
}

/** Column captions - visible from `lg` up only (on phones each row is self-explanatory). */
export function JobListHeader() {
  return (
    <div aria-hidden className={`t-label hidden gap-x-4 border-b border-line bg-panel-2/70 px-5 py-2.5 text-ink-soft lg:grid ${JOB_GRID}`}>
      <span>Vehicle</span><span>Work</span><span>Status</span><span>Job · created</span><span />
    </div>
  )
}
