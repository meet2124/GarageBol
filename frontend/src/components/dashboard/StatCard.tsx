import type { ReactNode } from 'react'

const TONES = {
  blue: 'bg-brand-soft text-brand',
  amber: 'bg-wait-soft text-wait',
  green: 'bg-ok-soft text-ok',
  slate: 'bg-panel-2 text-ink-soft',
}

/** One headline number. `hint` is a short, factual line under it (never a made-up trend). */
export function StatCard({ label, value, icon, tone, hint }: { label: string; value: ReactNode; icon: ReactNode; tone: keyof typeof TONES; hint?: string }) {
  return (
    <div className="flex items-center gap-3.5 rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5">
      <span aria-hidden className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${TONES[tone]}`}>{icon}</span>
      <div className="min-w-0">
        <span className="t-label block text-ink-soft">{label}</span>
        <span className="mt-0.5 block text-[1.75rem] font-bold leading-8 tabular-nums">{value}</span>
        {hint && <span className="t-small block truncate text-ink-soft">{hint}</span>}
      </div>
    </div>
  )
}
