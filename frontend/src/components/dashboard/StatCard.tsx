import type { ReactNode } from 'react'

const TONES = {
  blue: 'bg-brand-soft text-brand',
  amber: 'bg-wait-soft text-wait',
  green: 'bg-ok-soft text-ok',
  slate: 'bg-slate-100 text-ink',
}

export function StatCard({ label, value, icon, tone }: { label: string; value: number; icon: ReactNode; tone: keyof typeof TONES }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
      <div className={`mb-2 inline-grid h-10 w-10 place-items-center rounded-xl ${TONES[tone]}`}>{icon}</div>
      <div className="text-3xl font-extrabold">{value}</div>
      <div className="text-sm font-semibold text-ink-soft">{label}</div>
    </div>
  )
}
