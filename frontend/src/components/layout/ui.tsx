import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react'
import type { JobStatus } from '../../types'
import { STATUS_LABEL } from '../../utils/format'

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-dark disabled:bg-slate-300',
  secondary: 'bg-white text-ink border border-line hover:bg-slate-50 disabled:text-slate-400',
  success: 'bg-ok text-white hover:bg-green-800 disabled:bg-slate-300',
  danger: 'bg-white text-bad border border-red-200 hover:bg-bad-soft',
  ghost: 'text-brand hover:bg-brand-soft',
}

export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...p}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
    />
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-white p-4 shadow-sm sm:p-5 ${className}`}>{children}</section>
}

const BADGE: Record<JobStatus | 'draft', string> = {
  draft: 'bg-wait-soft text-wait',
  confirmed: 'bg-brand-soft text-brand',
  in_progress: 'bg-wait-soft text-wait',
  completed: 'bg-ok-soft text-ok',
}
export function StatusBadge({ status }: { status: JobStatus | 'draft' }) {
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${BADGE[status]}`}>{STATUS_LABEL[status]}</span>
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center">
      <div className="text-brand">{icon}</div>
      <h3 className="text-lg font-bold">{title}</h3>
      <div className="max-w-sm text-sm text-ink-soft">{children}</div>
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-ink-soft">
      <Loader2 className="animate-spin" size={20} /> {label}…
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
    error: 'border-red-200 bg-bad-soft text-bad',
    warn: 'border-amber-200 bg-wait-soft text-wait',
    ok: 'border-green-200 bg-ok-soft text-ok',
    info: 'border-blue-200 bg-brand-soft text-brand-dark',
  }
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border p-3 text-sm font-medium ${tones[tone]}`}>
      {tone === 'ok' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertTriangle size={18} className="mt-0.5 shrink-0" />}
      <div className="flex-1">{children}{action && <div className="mt-2">{action}</div>}</div>
      {onDismiss && (
        <button aria-label="Dismiss" onClick={onDismiss} className="rounded p-1 hover:bg-black/5"><X size={16} /></button>
      )}
    </div>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}
