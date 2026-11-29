import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react'
import type { JobStatus } from '../../types'
import { STATUS_LABEL } from '../../utils/format'

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:brightness-110 disabled:opacity-40',
  secondary: 'border border-line bg-panel text-ink hover:bg-panel-2 disabled:opacity-50',
  success: 'bg-ok text-white hover:brightness-110 disabled:opacity-40',
  danger: 'border border-line bg-panel text-bad hover:bg-bad-soft',
  ghost: 'text-brand hover:bg-brand-soft',
}

export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...p}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:cursor-not-allowed active:scale-[.98] ${VARIANTS[variant]} ${className}`}
    />
  )
}

export function Card({ children, className = '', ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`rounded-xl border border-line bg-panel p-4 sm:p-5 ${className}`}>{children}</section>
}

export function SectionLabel({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-soft">{icon}{children}</h2>
}

const BADGE: Record<JobStatus | 'draft', string> = {
  draft: 'bg-wait-soft text-wait',
  confirmed: 'bg-brand-soft text-brand',
  in_progress: 'bg-wait-soft text-wait',
  completed: 'bg-ok-soft text-ok',
}
export function StatusBadge({ status }: { status: JobStatus | 'draft' }) {
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${BADGE[status]}`}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />{STATUS_LABEL[status]}</span>
}
export function DemoBadge() {
  return <span title="Sample data, not a real customer job" className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Demo</span>
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">{icon}</div>
      <h3 className="text-base font-semibold">{title}</h3>
      <div className="max-w-sm text-sm text-ink-soft">{children}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-ink-soft">
      <Loader2 className="animate-spin" size={18} /> {label}…
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />
}
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-2">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-[76px] w-full" />)}
    </div>
  )
}

export function Notice({ tone = 'error', children, onDismiss, action }: {
  tone?: 'error' | 'warn' | 'ok' | 'info'
  children: ReactNode
  onDismiss?: () => void
  action?: ReactNode
}) {
  const tones = {
    error: 'border-bad/30 bg-bad-soft text-bad',
    warn: 'border-wait/30 bg-wait-soft text-wait',
    ok: 'border-ok/30 bg-ok-soft text-ok',
    info: 'border-brand/25 bg-brand-soft text-brand',
  }
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-lg border p-3 text-sm font-medium ${tones[tone]}`}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <div className="flex-1">{children}{action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}</div>
      {onDismiss && <button aria-label="Dismiss" onClick={onDismiss} className="rounded p-1 hover:bg-black/5"><X size={15} /></button>}
    </div>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export const inputClass = 'min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm transition focus:border-brand'

export function Chip({ active, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...p}
      className={`min-h-9 rounded-full border px-3.5 text-sm font-medium transition disabled:opacity-50 ${active ? 'border-brand bg-brand text-white' : 'border-line bg-panel text-ink hover:bg-panel-2'}`}
    >{children}</button>
  )
}
