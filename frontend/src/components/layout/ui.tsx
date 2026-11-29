import { cloneElement, isValidElement, useEffect, useId, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, Check, CheckCircle2, Info, Loader2, X } from 'lucide-react'
import type { JobStatus } from '../../types'
import { STATUS_LABEL } from '../../utils/format'

/* =====================================================================================================================
   GarageBol UI primitives. One file, one look: change a token in index.css or a class here and every screen follows.
   Sizes:  Button sm 36px / md 44px (default, the touch target) / lg 52px.   Inputs 44px.   Cards: rounded-xl, p-4 sm:p-5.
   ===================================================================================================================== */

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'ghost'
type Size = 'sm' | 'md' | 'lg'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand shadow-card hover:bg-brand-dark disabled:opacity-40',
  secondary: 'border border-line bg-panel text-ink shadow-card hover:bg-panel-2 disabled:opacity-50',
  success: 'bg-ok text-on-ok shadow-card hover:brightness-110 disabled:opacity-40',
  danger: 'border border-line bg-panel text-bad hover:bg-bad-soft disabled:opacity-50',
  ghost: 'text-brand hover:bg-brand-soft disabled:opacity-50',
}
const SIZES: Record<Size, string> = { sm: 'min-h-9 px-3 text-[13px]', md: 'min-h-11 px-4 text-sm', lg: 'min-h-[52px] px-6 text-base' }

export function Button({ variant = 'primary', size = 'md', loading = false, className = '', children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition duration-150 active:scale-[.98] disabled:active:scale-100 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
    >
      {loading && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function IconButton({ label, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...p} aria-label={label} title={label} className={`inline-grid h-9 w-9 place-items-center rounded-lg text-ink-soft transition hover:bg-panel-2 hover:text-ink disabled:opacity-40 ${className}`}>
      {children}
    </button>
  )
}

export function Card({ children, className = '', ...rest }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`rounded-2xl border border-line bg-panel p-4 shadow-card sm:p-5 ${className}`}>{children}</section>
}

export function SectionLabel({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return <h2 className="t-label mb-2 flex items-center gap-1.5 text-ink-soft">{icon}{children}</h2>
}

/* ---- Badges / status ---- */
type Tone = 'neutral' | 'brand' | 'ok' | 'wait' | 'bad'
const TONE: Record<Tone, string> = {
  neutral: 'bg-panel-2 text-ink-soft', brand: 'bg-brand-soft text-brand', ok: 'bg-ok-soft text-ok', wait: 'bg-wait-soft text-wait', bad: 'bg-bad-soft text-bad',
}
export function Badge({ tone = 'neutral', dot = false, className = '', children }: { tone?: Tone; dot?: boolean; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[tone]} ${className}`}>
      {dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  )
}
const STATUS_TONE: Record<JobStatus | 'draft', Tone> = { draft: 'wait', confirmed: 'brand', in_progress: 'wait', completed: 'ok' }
export function StatusBadge({ status }: { status: JobStatus | 'draft' }) {
  return <Badge tone={STATUS_TONE[status]} dot>{STATUS_LABEL[status]}</Badge>
}
export function DemoBadge() {
  return <span title="Sample data, not a real customer job" className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Demo</span>
}

/* ---- Empty / loading ---- */
export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-panel/60 px-6 py-9 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">{icon}</div>
      <h3 className="t-heading">{title}</h3>
      <div className="t-small max-w-sm text-ink-soft">{children}</div>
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

/* ---- Feedback ---- */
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
    <div role={tone === 'error' ? 'alert' : 'status'} className={`fade-in flex items-start gap-3 rounded-xl border border-l-4 p-3.5 text-sm font-medium ${tones[tone]}`}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}{action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}</div>
      {onDismiss && <button aria-label="Dismiss" onClick={onDismiss} className="rounded p-1 hover:bg-black/5"><X size={15} /></button>}
    </div>
  )
}

export interface Crumb { label: string; to?: string }
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="t-small mb-1.5">
      <ol className="flex flex-wrap items-center gap-1 text-ink-soft">
        {crumbs.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden>/</span>}
            {c.to && i < crumbs.length - 1
              ? <Link to={c.to} className="font-medium hover:text-ink hover:underline">{c.label}</Link>
              : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className={i === crumbs.length - 1 ? 'font-medium text-ink' : ''}>{c.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function PageHeader({ title, subtitle, action, crumbs }: { title: string; subtitle?: string; action?: ReactNode; crumbs?: Crumb[] }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {crumbs && <Breadcrumbs crumbs={crumbs} />}
        <h1 className="t-title">{title}</h1>
        {subtitle && <p className="t-body mt-0.5 text-ink-soft">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

/* ---- Form controls ---- */
export const inputClass = 'min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm transition duration-150 hover:border-faint focus:border-brand'

/** A labelled control. The label names the control; hint and error are linked with aria-describedby (they are NOT part of the name). */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  const id = useId()
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined
  const control = isValidElement(children) ? cloneElement(children as React.ReactElement<Record<string, unknown>>, { id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined }) : children
  return (
    <div className="block text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      <div className="mt-1">{control}</div>
      {hint && !error && <span id={`${id}-hint`} className="t-small mt-1 block font-normal text-ink-soft">{hint}</span>}
      {error && <span id={`${id}-err`} role="alert" className="t-small mt-1 block font-medium text-bad">{error}</span>}
    </div>
  )
}

export function Chip({ active, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...p}
      className={`min-h-10 rounded-full border px-4 text-sm font-medium transition duration-150 disabled:opacity-50 ${className} ${active ? 'border-brand bg-brand text-on-brand shadow-card' : 'border-line bg-panel text-ink hover:border-faint hover:bg-panel-2'}`}
    >{children}</button>
  )
}

/* ---- Modal / confirmation ---- */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Accessible modal: labelled, Escape and backdrop close it, focus moves in, Tab stays inside, and focus returns on close. */
export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children?: ReactNode; footer?: ReactNode }) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
      if (e.key !== 'Tab' || !panel.current) return
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!items.length) return
      const [a, z] = [items[0], items[items.length - 1]]
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus() }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.() }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fade-in fixed inset-0 z-50 grid place-items-end bg-black/50 p-3 sm:place-items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="pop-in w-full max-w-md rounded-xl border border-line bg-panel p-5 shadow-pop">
        <h2 id={titleId} className="t-heading">{title}</h2>
        {children && <div className="t-body mt-2 text-ink-soft">{children}</div>}
        {footer && <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = 'Cancel', tone = 'danger', onConfirm, onCancel }: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      open={open} onClose={onCancel} title={title}
      footer={<>
        <Button variant="secondary" data-autofocus onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} className={tone === 'danger' ? '!bg-bad !text-on-bad hover:brightness-110' : ''} onClick={onConfirm}>{confirmLabel}</Button>
      </>}
    >{message}</Modal>
  )
}

/* ---- Progress ---- */
export interface Step { key: string; label: string }
/** Where the mechanic is in a multi-step flow. Compact on phones (only the current label is shown). */
export function Stepper({ steps, current, ariaLabel = 'Progress' }: { steps: Step[]; current: number; ariaLabel?: string }) {
  return (
    <ol aria-label={ariaLabel} className="flex items-center gap-1.5 sm:gap-2">
      {steps.map((s, i) => {
        const done = i < current
        const now = i === current
        return (
          <li key={s.key} aria-current={now ? 'step' : undefined} className="flex items-center gap-1.5 sm:gap-2">
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold transition-colors ${done ? 'bg-ok text-on-ok' : now ? 'bg-brand text-on-brand' : 'border border-line bg-panel text-ink-soft'}`}>
              {done ? <Check size={13} aria-hidden /> : i + 1}
            </span>
            <span className={`text-[13px] font-medium ${now ? 'text-ink' : 'hidden text-ink-soft sm:inline'}`}>{s.label}</span>
            {i < steps.length - 1 && <span aria-hidden className={`h-px w-3 sm:w-6 ${done ? 'bg-ok' : 'bg-line'}`} />}
          </li>
        )
      })}
    </ol>
  )
}

/* ---- Tabs (a real tablist: arrow keys move between tabs) ---- */
export function Tabs<T extends string>({ tabs, value, onChange, ariaLabel }: { tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; ariaLabel: string }) {
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (n === null) return
    e.preventDefault()
    const at = (n + tabs.length) % tabs.length
    onChange(tabs[at].value)
    ;(e.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[at] as HTMLElement | undefined)?.focus()
  }
  return (
    <div role="tablist" aria-label={ariaLabel} className="flex max-w-full gap-1 overflow-x-auto overflow-y-hidden border-b border-line pb-px">
      {tabs.map((t, i) => (
        <button
          key={t.value} role="tab" aria-selected={value === t.value} tabIndex={value === t.value ? 0 : -1} onClick={() => onChange(t.value)} onKeyDown={(e) => onKey(e, i)}
          className={`-mb-px min-h-11 shrink-0 border-b-2 px-4 text-sm font-semibold transition duration-150 ${value === t.value ? 'border-brand text-brand' : 'border-transparent text-ink-soft hover:border-faint hover:text-ink'}`}
        >{t.label}{t.count != null && <span className="ml-1.5 text-xs text-ink-soft">{t.count}</span>}</button>
      ))}
    </div>
  )
}

/* ---- Switch (role="switch") ---- */
export function Toggle({ checked, onChange, label, description, disabled, hideLabel = false }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean; hideLabel?: boolean }) {
  const id = useId()
  return (
    <div className={`flex items-start justify-between gap-4 ${hideLabel ? '' : 'py-2.5'}`}>
      <div className={hideLabel ? 'sr-only' : 'min-w-0'}>
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium">{label}</label>
        {description && <p className="t-small mt-0.5 text-ink-soft">{description}</p>}
      </div>
      <button
        id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors duration-150 disabled:opacity-40 ${checked ? 'bg-brand' : 'bg-faint'}`}
      >
        <span aria-hidden className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-150 ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  )
}

/** A small coloured square with an icon - the visual anchor of a card or stat. */
export function IconTile({ tone = 'brand', children }: { tone?: 'brand' | 'ok' | 'wait' | 'bad' | 'neutral'; children: ReactNode }) {
  const t = { brand: 'bg-brand-soft text-brand', ok: 'bg-ok-soft text-ok', wait: 'bg-wait-soft text-wait', bad: 'bg-bad-soft text-bad', neutral: 'bg-panel-2 text-ink-soft' }[tone]
  return <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${t}`}>{children}</span>
}

/** A quiet, single-line remark: information that should be visible but must not compete with the work on the page. */
export function InlineNote({ children }: { children: ReactNode }) {
  return <p className="t-small flex items-start gap-2 text-ink-soft"><Info size={14} className="mt-0.5 shrink-0 text-brand" aria-hidden /><span>{children}</span></p>
}
