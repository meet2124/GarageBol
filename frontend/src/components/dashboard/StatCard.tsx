import type { ReactNode } from 'react'

const TONES = {
  blue: 'text-brand',
  amber: 'text-wait',
  green: 'text-ok',
  slate: 'text-ink-soft',
}

export function StatCard({ label, value, icon, tone }: { label: string; value: number; icon: ReactNode; tone: keyof typeof TONES }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between text-ink-soft">
        <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
        <span className={TONES[tone]}>{icon}</span>
      </div>
      <div className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value}</div>
    </div>
  )
}
