import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Volume2 } from 'lucide-react'
import { DemoBadge, EmptyState, Notice, PageHeader, Spinner, StatusBadge } from '../components/layout/ui'
import { AssistantPanel } from '../components/voice/AssistantPanel'
import { useSettings } from '../hooks/useSettings'
import { ApiError, api } from '../services/api'
import type { VehicleHistory } from '../types'
import { formatDate, formatRegistration, itemLabel } from '../utils/format'

export default function VehicleHistoryPage() {
  const { registration } = useParams()
  const { language, voiceRate, voiceUris } = useSettings()
  const [h, setH] = useState<VehicleHistory | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setH(null); setMissing(false); setError(null)
    api.vehicleHistory(registration!).then(setH).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else setError((e as Error).message)
    })
  }, [registration])

  if (missing) return <EmptyState icon={<Volume2 size={36} />} title="No history for this vehicle">There is no recorded job for {formatRegistration(registration)} yet.</EmptyState>
  if (error) return <Notice>{error}</Notice>
  if (!h) return <Spinner />

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader crumbs={[{ label: 'Jobs', to: '/jobs' }, { label: 'Vehicle history' }, { label: formatRegistration(h.registration) }]} title={formatRegistration(h.registration)} subtitle={`${h.model ?? 'Model not recorded'} · ${h.jobs.length} job${h.jobs.length === 1 ? '' : 's'}`} />
      <div className="mb-5"><AssistantPanel said={h.summary} lang={language === 'auto' ? 'hi-IN' : language} id={`history-${h.registration}`} rate={voiceRate} voiceUris={voiceUris} autoSpeak={false} /></div>
      <ol className="space-y-3 border-l-2 border-line pl-4">
        {h.jobs.map((j) => (
          <li key={j.id} className="relative">
            <span className="absolute -left-[1.4rem] top-5 h-3 w-3 rounded-full border-2 border-surface bg-brand" />
            <Link to={`/jobs/${j.id}`} className="block rounded-xl border border-line bg-panel p-4 hover:bg-panel-2">
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{formatDate(j.created_at)}</span><StatusBadge status={j.status} />{j.is_demo && <DemoBadge />}</div>
              <p className="mt-1 text-sm text-ink-soft">{j.items.map(itemLabel).join(', ') || 'No work recorded'}</p>
              <p className="mt-0.5 text-xs text-ink-soft">{j.job_number}</p>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  )
}
